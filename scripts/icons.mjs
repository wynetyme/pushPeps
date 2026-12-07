import sharp from 'sharp';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="110" fill="#174d3d"/><g fill="none" stroke="#f4faef" stroke-width="23" stroke-linecap="round" stroke-linejoin="round"><path d="M216 131h80M226 134v104l-73 125c-11 20 1 38 23 38h160c22 0 34-18 23-38l-73-125V134"/><path d="M190 307h132"/></g><circle cx="253" cy="347" r="12" fill="#bdd6ad"/><circle cx="286" cy="369" r="8" fill="#bdd6ad"/></svg>`;
for (const size of [192, 512])
  await sharp(Buffer.from(svg)).resize(size).png().toFile(`public/icon-${size}.png`);
await sharp(Buffer.from(svg.replace('rx="110"', 'rx="0"')))
  .png()
  .toFile('public/icon-maskable.png');
