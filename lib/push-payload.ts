type PushNotice = {
  id: string;
  kind: string;
  title: string;
  body: string;
  actor_id: string;
};

export function pushPayload(notice: PushNotice | undefined, actorName?: string) {
  const outOfStock =
    notice?.kind === 'stock' && notice.body === 'Availability changed to Out of Stock';
  return {
    title: outOfStock ? `${notice.title} · Out of Stock` : 'PepUp · Team update',
    body: outOfStock
      ? `Reported out of stock by ${actorName?.trim() || 'a team member'}.`
      : 'There’s a new update in your team inbox.',
    tag: notice?.id,
    url: '/?tab=notifications',
  };
}
