export function assertSeedEnvironment(nodeEnv = process.env.NODE_ENV): void {
  if (nodeEnv !== 'development') {
    throw new Error('Seed refused. Set NODE_ENV=development. Seeds never run in staging or production.');
  }
}
