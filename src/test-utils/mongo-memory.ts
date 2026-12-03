import {
  getConnectionToken,
  ModelDefinition,
  MongooseModule,
} from '@nestjs/mongoose';
import { Provider } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection } from 'mongoose';

// A throwaway MongoDB for tests that need real queries, indexes and
// updates. Downloads the MongoDB binary on first use.
export async function createMongoTestingModule(
  models: ModelDefinition[],
  providers: Provider[] = [],
) {
  const mongo = await MongoMemoryServer.create();
  const module = await Test.createTestingModule({
    imports: [
      MongooseModule.forRoot(mongo.getUri(), { dbName: 'test' }),
      MongooseModule.forFeature(models),
    ],
    providers,
  }).compile();
  const connection = module.get<Connection>(getConnectionToken());
  // Unique indexes must exist before the tests rely on them.
  await Promise.all(
    Object.values(connection.models).map((model) => model.syncIndexes()),
  );

  return {
    module,
    connection,
    async clear() {
      await Promise.all(
        Object.values(connection.collections).map((c) => c.deleteMany({})),
      );
    },
    async close() {
      await module.close();
      await mongo.stop();
    },
  };
}
