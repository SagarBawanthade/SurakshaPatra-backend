import { ContractDatabase } from './database.js';
import { MongoDatabase } from './mongoDatabase.js';

export function resolveDatabaseProvider(config) {
  const provider = (config?.database?.provider || 'auto').toLowerCase();
  const hasMongoUri = Boolean(config?.database?.mongodbUri);

  if (provider === 'mongodb') {
    return 'mongodb';
  }
  if (provider === 'sqlite') {
    return 'sqlite';
  }
  return hasMongoUri ? 'mongodb' : 'sqlite';
}

export function createDatabase({ config, logger = null } = {}) {
  const provider = resolveDatabaseProvider(config);

  if (provider === 'mongodb') {
    return new MongoDatabase({
      uri: config.database.mongodbUri,
      dbName: config.database.mongodbDbName,
      pdfBucketName: config.database.mongodbPdfBucket,
      connectTimeoutMs: config.database.mongodbConnectTimeoutMs,
      logger,
    });
  }

  return new ContractDatabase(config.storage.dbPath);
}

export { ContractDatabase, MongoDatabase };
