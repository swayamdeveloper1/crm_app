import { PoolClient } from 'pg';
import { getClient } from '../config/database';
import { discardNotificationPublishes, flushNotificationPublishes } from '../modules/pipeline/notificationHub';

export async function executeTransaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    flushNotificationPublishes(client);
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    discardNotificationPublishes(client);
    throw error;
  } finally {
    client.release();
  }
}
