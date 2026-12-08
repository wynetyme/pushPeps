import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function pinName(first: string, initial: string) {
  const cleanFirst = first.trim().replace(/\s+/g, ' ');
  const cleanInitial = initial.trim();
  if (!/^[\p{L}][\p{L}' -]{0,29}$/u.test(cleanFirst) || !/^\p{L}$/u.test(cleanInitial))
    throw new Error('Enter a first name and one last-name initial.');
  return `${cleanFirst} ${cleanInitial.toUpperCase()}.`;
}

export function validPin(pin: string) {
  if (!/^\d{4}$/.test(pin)) throw new Error('PIN must be exactly four digits.');
}

function pepper() {
  const secret = process.env.PUSH_DISPATCH_SECRET;
  if (!secret) throw new Error('PIN sign-in is not configured.');
  return `pepup-pin-v1:${secret}`;
}

function digest(pin: string, salt: string) {
  return scryptSync(pin, `${pepper()}:${salt}`, 32).toString('hex');
}

export function makePinHash(pin: string) {
  validPin(pin);
  const salt = randomBytes(24).toString('hex');
  return { salt, pin_hash: digest(pin, salt) };
}

export function checkPin(pin: string, salt: string, expected: string) {
  if (!/^\d{4}$/.test(pin) || !/^[a-f0-9]{64}$/.test(expected)) return false;
  return timingSafeEqual(Buffer.from(digest(pin, salt)), Buffer.from(expected));
}

export function registrationKey(request: Request) {
  const ip =
    request.headers.get('x-vercel-forwarded-for') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown';
  return createHmac('sha256', pepper()).update(`registration:${ip}`).digest('hex');
}
