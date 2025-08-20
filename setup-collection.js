import { randomUUID } from 'node:crypto';
import { config as loadEnv } from 'dotenv';
import {
  Keypair,
  PayerBuilder,
  NilauthClient,
} from '@nillion/nuc';
import { SecretVaultBuilderClient } from '@nillion/secretvaults';

// Load environment variables
loadEnv();

const config = {
  NILCHAIN_URL: process.env.NILCHAIN_URL,
  NILAUTH_URL: process.env.NILAUTH_URL,
  NILDB_NODES: process.env.NILDB_NODES.split(','),
  BUILDER_PRIVATE_KEY: process.env.BUILDER_PRIVATE_KEY,
};

async function setupCollection() {
  try {
    const builderKeypair = Keypair.from(config.BUILDER_PRIVATE_KEY);
    
    const payer = await new PayerBuilder()
      .keypair(builderKeypair)
      .chainUrl(config.NILCHAIN_URL)
      .build();

    const nilauth = await NilauthClient.from(config.NILAUTH_URL, payer);

    const builder = await SecretVaultBuilderClient.from({
      keypair: builderKeypair,
      urls: {
        chain: config.NILCHAIN_URL,
        auth: config.NILAUTH_URL,
        dbs: config.NILDB_NODES,
      },
    });

    await builder.refreshRootToken();

    // Register builder if not already registered
    try {
      const existingProfile = await builder.readProfile();
      console.log('Builder already registered:', existingProfile.data.name);
    } catch (error) {
      await builder.register({
        did: builderKeypair.toDid().toString(),
        name: 'Password Manager Builder',
      });
      console.log('Builder registered successfully');
    }

    // Create collection
    const collectionId = randomUUID();
    const collection = {
      _id: collectionId,
      type: 'owned',
      name: 'Password Collection',
      schema: {
        $schema: 'http://json-schema.org/draft-07/schema#',
        type: 'array',
        uniqueItems: true,
        items: {
          type: 'object',
          properties: {
            _id: { type: 'string', format: 'uuid' },
            title: { type: 'string' },
            website: { type: 'string' },
            username: { type: 'string' },
            password: { type: 'string' },
            notes: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },

          },
          required: ['_id', 'website', 'username', 'password'],
        },
      },
    };

    const createResults = await builder.createCollection(collection);
    console.log('Collection created successfully. Collection ID:', collectionId);
    console.log('Add this collection ID to your .env file as COLLECTION_ID');

  } catch (error) {
    console.error('Error setting up collection:', error);
  }
}

setupCollection();