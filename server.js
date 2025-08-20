

import { randomUUID } from 'node:crypto';
import { config as loadEnv } from 'dotenv';
import express from 'express';
import cors from 'cors';
import {
  Keypair,
  NilauthClient,
  PayerBuilder,
  NucTokenBuilder,
  Command,
} from '@nillion/nuc';
import {
  SecretVaultBuilderClient,
  SecretVaultUserClient,
} from '@nillion/secretvaults';

loadEnv();

const config = {
  NILCHAIN_URL: process.env.NILCHAIN_URL,
  NILAUTH_URL: process.env.NILAUTH_URL,
  NILDB_NODES: process.env.NILDB_NODES?.split(','),
  BUILDER_PRIVATE_KEY: process.env.BUILDER_PRIVATE_KEY,
  COLLECTION_ID: process.env.COLLECTION_ID,
  PORT: process.env.PORT || 3001
};

if (!config.BUILDER_PRIVATE_KEY) {
  console.error('❌ Please set BUILDER_PRIVATE_KEY in your .env file');
  process.exit(1);
}

if (!config.NILDB_NODES) {
  console.error('❌ Please set NILDB_NODES in your .env file');
  process.exit(1);
}

const app = express();
app.use(cors());
app.use(express.json());

// Force JSON content type for all responses
app.use((req, res, next) => {
  res.setHeader('Content-Type', 'application/json');
  next();
});

// Handle JSON parsing errors
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ 
      error: 'Invalid JSON',
      details: err.message 
    });
  }
  next();
});

// API error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    error: 'Internal server error',
    message: err.message
  });
});

// Simple ping endpoint to verify server is running
app.get('/ping', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Store keypairs and clients at module level for reuse
let builderKeypair;
let builderDid;
let builder;
let nilauth;
let collectionId = 'COLLECTION_ID_HERE';

// Initialize Nillion clients and create collection
async function initializeNillion() {
  try {
    console.log('Starting Nillion initialization...');
    
    builderKeypair = Keypair.from(config.BUILDER_PRIVATE_KEY);
    builderDid = builderKeypair.toDid().toString();
    
    console.log('Builder DID:', builderDid);

    console.log('Creating payer...');
    const payer = await new PayerBuilder()
      .keypair(builderKeypair)
      .chainUrl(config.NILCHAIN_URL)
      .build();

    console.log('Creating Nilauth client...');
    nilauth = await NilauthClient.from(config.NILAUTH_URL, payer);

    console.log('Creating SecretVaultBuilderClient...');
    builder = await SecretVaultBuilderClient.from({
      keypair: builderKeypair,
      urls: {
        chain: config.NILCHAIN_URL,
        auth: config.NILAUTH_URL,
        dbs: config.NILDB_NODES,
      },
    });

    console.log('Refreshing root token...');
    await builder.refreshRootToken();

    console.log('Checking builder registration...');
    try {
      const existingProfile = await builder.readProfile();
      console.log('✅ Builder already registered:', existingProfile.data.name);
    } catch (profileError) {
      console.log('Builder not registered, attempting registration...');
      try {
        await builder.register({
          did: builderDid,
          name: 'Password Manager Builder',
        });
        console.log('✅ Builder registered successfully');
      } catch (registerError) {
        console.log('Registration error:', registerError.message || 'Unknown error');
        if (registerError.message && registerError.message.includes('duplicate key')) {
          console.log('✅ Builder already registered (duplicate key)');
        } else {
          throw registerError;
        }
      }
    }

    // Use hardcoded collection ID
    console.log('Using hardcoded collection ID:', collectionId);

    console.log('✅ Nillion initialization complete');
  } catch (error) {
    console.error('❌ Nillion initialization failed:', error);
    throw error;
  }
}

app.get('/health', async (req, res) => {
    try {
      const health = {
        status: 'ok',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        nillionStatus: {
          initialized: !!builder && !!nilauth,
          builderDid: builderDid || null,
          collectionId: collectionId || null
        },
        environment: {
          nodeVersion: process.version,
          platform: process.platform,
          memory: process.memoryUsage()
        }
      };
      
      res.json(health);
    } catch (error) {
      res.status(500).json({
        status: 'error',
        timestamp: new Date().toISOString(),
        error: error.message
      });
    }
  });
  
  // Create a new user and get their keypair
  app.post('/api/users', async (req, res) => {
    try {
      const userKeypair = Keypair.generate();
      const userDid = userKeypair.toDid().toString();
      
      // Convert private key to hex string
      const privateKeyHex = Buffer.from(userKeypair.privateKey()).toString('hex');
      
      res.json({
        did: userDid,
        privateKey: privateKeyHex,
        publicKey: userKeypair.publicKey()
      });
    } catch (error) {
      console.error('Error creating user:', error);
      res.status(500).json({ error: 'Failed to create user' });
    }
  });
  
  // Password routes
  app.post('/api/passwords', async (req, res) => {
    try {
      const { userPrivateKey, website, username, password, title, notes } = req.body;
      console.log('Received password creation request:', { website, username: '***' });
  
      if (!userPrivateKey || !website || !username || !password) {
        console.log('Missing required fields:', { 
          hasPrivateKey: !!userPrivateKey, 
          hasWebsite: !!website, 
          hasUsername: !!username, 
          hasPassword: !!password 
        });
        return res.status(400).json({ error: 'Missing required fields' });
      }
  
      try {
        const userKeypair = Keypair.from(userPrivateKey);
        const userDid = userKeypair.toDid().toString();
        console.log('User DID:', userDid);
  
        const user = await SecretVaultUserClient.from({
          baseUrls: config.NILDB_NODES,
          keypair: userKeypair,
        });
  
        console.log('Creating delegation token...');
        const delegation = NucTokenBuilder.extending(builder.rootToken)
          .command(new Command(['nil', 'db', 'data', 'create']))
          .audience(userKeypair.toDid())
          .expiresAt(Math.floor(Date.now() / 1000) + 3600)
          .build(builderKeypair.privateKey());
  
        const passwordData = {
          _id: randomUUID(),
          website,
          username,
          password,
          title,
          notes,
          createdAt: new Date().toISOString(),
        };
        console.log('Password data prepared:', { _id: passwordData._id, website });
  
        console.log('Storing password data...');
        const createResult = await user.createData(delegation, {
          owner: userDid,
          acl: {
            grantee: builderDid,
            read: true,
            write: false,
            execute: true,
          },
          collection: collectionId,
          data: [passwordData],
        });
        console.log('Password creation result:', createResult);
  
        res.json({ 
          message: 'Password added successfully',
          passwordId: passwordData._id
        });
      } catch (keypairError) {
        console.error('Error processing user keypair or storing data:', keypairError);
        res.status(400).json({ 
          error: 'Invalid user private key or error storing data',
          details: keypairError.message
        });
      }
    } catch (error) {
      console.error('Error adding password:', error);
      res.status(500).json({ 
        error: 'Failed to add password',
        details: error.message
      });
    }
  });
  
  app.get('/api/passwords/:id', async (req, res) => {
    try {
      const userPrivateKey = req.headers['x-user-private-key'];
      const passwordId = req.params.id;
      
      if (!userPrivateKey || !passwordId) {
        return res.status(401).json({ error: 'User private key and password ID required' });
      }
  
      const userKeypair = Keypair.from(userPrivateKey);
      const userDid = userKeypair.toDid().toString();
      console.log('User DID for GET request:', userDid);
  
      const user = await SecretVaultUserClient.from({
        baseUrls: config.NILDB_NODES,
        keypair: userKeypair,
      });
  
      // Read the password directly
      console.log('Reading password data for:', passwordId);
      const passwordData = await user.readData({
        collection: collectionId,
        document: passwordId,
      });
      console.log('Password data:', passwordData);
  
      res.json(passwordData.data);
    } catch (error) {
      console.error('Error fetching password:', error);
      console.error('Error details:', error.message);
      console.error('Error stack:', error.stack);
      res.status(500).json({ 
        error: 'Failed to fetch password',
        details: error.message 
      });
    }
  });
  
  app.put('/api/passwords/:id', async (req, res) => {
    try {
      const { id } = req.params;
      const { userPrivateKey, website, username, password, title, notes } = req.body;
  
      if (!userPrivateKey || !website || !username || !password) {
        return res.status(400).json({ error: 'Missing required fields' });
      }
  
      const userKeypair = Keypair.from(userPrivateKey);
      const userDid = userKeypair.toDid().toString();
      console.log('User DID for UPDATE request:', userDid);
  
      const user = await SecretVaultUserClient.from({
        baseUrls: config.NILDB_NODES,
        keypair: userKeypair,
      });
  
      // Create delegation token for update operation
      console.log('Creating delegation token for update...');
      const delegation = NucTokenBuilder.extending(builder.rootToken)
        .command(new Command(['nil', 'db', 'data', 'update']))
        .audience(userKeypair.toDid())
        .expiresAt(Math.floor(Date.now() / 1000) + 3600)
        .build(builderKeypair.privateKey());
  
      const updatedData = {
        _id: id,
        website,
        username,
        password,
        title,
        notes,
        updatedAt: new Date().toISOString(),
      };
  
      console.log('Updating password data for:', id);
      await user.updateData(delegation, {
        collection: collectionId,
        document: id,
        data: updatedData,
      });
  
      res.json({ message: 'Password updated successfully' });
    } catch (error) {
      console.error('Error updating password:', error);
      res.status(500).json({ error: 'Failed to update password entry' });
    }
  });
  
  app.delete('/api/passwords/:id', async (req, res) => {
    try {
      const { id } = req.params;
      const userPrivateKey = req.headers['x-user-private-key'];
  
      if (!userPrivateKey) {
        return res.status(400).json({ error: 'Missing user private key' });
      }
  
      const userKeypair = Keypair.from(userPrivateKey);
      const userDid = userKeypair.toDid().toString();
      console.log('User DID for DELETE request:', userDid);
  
      const user = await SecretVaultUserClient.from({
        baseUrls: config.NILDB_NODES,
        keypair: userKeypair,
      });
  
      // Create delegation token for delete operation
      console.log('Creating delegation token for delete...');
      const delegation = NucTokenBuilder.extending(builder.rootToken)
        .command(new Command(['nil', 'db', 'data', 'delete']))
        .audience(userKeypair.toDid())
        .expiresAt(Math.floor(Date.now() / 1000) + 3600)
        .build(builderKeypair.privateKey());
  
      console.log('Deleting password data for:', id);
      await user.deleteData(delegation, {
        collection: collectionId,
        document: id,
      });
  
      res.json({ message: 'Password deleted successfully' });
    } catch (error) {
      console.error('Error deleting password:', error);
      res.status(500).json({ error: 'Failed to delete password entry' });
    }
  });


  // Start server
async function startServer() {
  try {
    console.log('Initializing Nillion services...');
    await initializeNillion();
    
    const server = app.listen(config.PORT, () => {
      console.log(`✅ Server running on port ${config.PORT}`);
      console.log('Try accessing http://localhost:' + config.PORT + '/ping to verify the server');
    });

    // Handle server shutdown
    process.on('SIGTERM', () => {
      console.log('SIGTERM received. Shutting down gracefully...');
      server.close(() => {
        console.log('Server closed');
        process.exit(0);
      });
    });

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    console.error('Make sure all environment variables are properly set and Nillion services are accessible.');
    process.exit(1);
  }
}

startServer();