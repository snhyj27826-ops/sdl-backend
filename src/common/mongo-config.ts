import { ConfigService } from '@nestjs/config';
import { MongooseModuleOptions } from '@nestjs/mongoose';

// Shared by the app and the command-line scripts.
export function mongoConfig(config: ConfigService): MongooseModuleOptions {
  const isProduction = config.get<string>('NODE_ENV') === 'production';
  return {
    uri: isProduction
      ? config.getOrThrow<string>('MONGO_URI')
      : config.get<string>('MONGO_URI_LOCAL', 'mongodb://localhost:27017'),
    dbName: config.get<string>('DB_NAME'),
  };
}
