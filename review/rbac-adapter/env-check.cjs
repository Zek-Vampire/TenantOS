'use strict';

const { MongoClient } = require('../../database/node_modules/mongodb');

async function main() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  try {
    await client.connect();
    const admin = client.db('admin');
    const hello = await admin.command({ hello: 1 });
    const buildInfo = await admin.command({ buildInfo: 1 });
    console.log(JSON.stringify({
      ok: true,
      version: buildInfo.version,
      topology: {
        isWritablePrimary: hello.isWritablePrimary,
        secondary: hello.secondary || false,
        setName: hello.setName || null,
        msg: hello.msg || null,
        hosts: hello.hosts || null,
        primary: hello.primary || null,
        logicalSessionTimeout: hello.logicalSessionTimeoutMinutes ?? null,
      },
      maxWireVersion: hello.maxWireVersion,
    }, null, 2));

    if (hello.setName) {
      const status = await admin.command({ replSetGetStatus: 1 });
      console.log(JSON.stringify({
        replSet: status.set,
        members: (status.members || []).map(m => ({ name: m.name, stateStr: m.stateStr, health: m.health })),
      }, null, 2));
    }
  } catch (error) {
    console.log(JSON.stringify({ ok: false, error: error.message, code: error.code }, null, 2));
    process.exitCode = 1;
  } finally {
    await client.close().catch(() => {});
  }
}

main();
