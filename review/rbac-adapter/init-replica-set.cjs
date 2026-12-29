'use strict';

const { MongoClient } = require('../../database/node_modules/mongodb');

const host = process.env.TENANTOS_TEST_MONGODB_HOST || '127.0.0.1:27019';
const directUri = `mongodb://${host}/?directConnection=true`;

async function main() {
  const client = new MongoClient(directUri, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  const admin = client.db('admin');

  let hello = await admin.command({ hello: 1 });
  if (!hello.setName) {
    await admin.command({
      replSetInitiate: {
        _id: 'tenantos-rs',
        members: [{ _id: 0, host }],
      },
    });
  }

  for (let attempt = 0; attempt < 60; attempt += 1) {
    hello = await admin.command({ hello: 1 }).catch(() => null);
    if (hello?.isWritablePrimary) {
      const buildInfo = await admin.command({ buildInfo: 1 });
      console.log(JSON.stringify({
        ready: true,
        version: buildInfo.version,
        setId: hello.setName,
        hosts: hello.hosts,
        isWritablePrimary: hello.isWritablePrimary,
      }, null, 2));
      await client.close();
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }

  throw new Error('Replica set did not become primary in time');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
