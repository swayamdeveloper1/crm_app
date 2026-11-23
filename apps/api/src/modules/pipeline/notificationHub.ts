import { PoolClient } from 'pg';

type Subscriber = {
  userId: string;
  write: (chunk: string) => void;
  close: () => void;
};

const subscribers = new Set<Subscriber>();
const pending = new WeakMap<PoolClient, Set<string>>();

export function subscribe(userId: string, write: (chunk: string) => void, close: () => void): () => void {
  const subscriber = { userId, write, close };
  subscribers.add(subscriber);
  return () => subscribers.delete(subscriber);
}

export function publishNotification(userId: string): void {
  const payload = `event: notification\ndata: {}\n\n`;
  for (const subscriber of subscribers) {
    if (subscriber.userId === userId) subscriber.write(payload);
  }
}

export function closeUserStreams(userId: string): void {
  for (const subscriber of [...subscribers]) {
    if (subscriber.userId === userId) subscriber.close();
  }
}

export function stageNotification(client: PoolClient, userId: string): void {
  const ids = pending.get(client) ?? new Set<string>();
  ids.add(userId);
  pending.set(client, ids);
}

export function flushNotificationPublishes(client: PoolClient): void {
  const ids = pending.get(client);
  pending.delete(client);
  if (!ids) return;
  for (const userId of ids) publishNotification(userId);
}

export function discardNotificationPublishes(client: PoolClient): void {
  pending.delete(client);
}
