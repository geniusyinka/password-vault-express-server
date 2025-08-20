# Mobile App Server

A secure backend Express server for Nillion's NilDB, providing password management functionality with user-owned collections and secure credential storage.

## Overview

This server enables users to securely store and manage their passwords using Nillion's decentralized infrastructure. It provides a RESTful API for creating, reading, updating, and deleting password entries with end-to-end encryption.



## Prerequisites

- Node.js (v18 or higher)
- pnpm
- Access to Nillion services (NilChain, NilAuth, NilDB nodes)

## Installation

1. Clone the repository:
```bash
cd mobile-app-server
```

2. Install dependencies:
```bash
pnpm install
```

3. Create a `.env` file in the root directory with the following variables:
```env
NILCHAIN_URL=your_nilchain_url
NILAUTH_URL=your_nilauth_url
NILDB_NODES=node1_url,node2_url,node3_url
BUILDER_PRIVATE_KEY=your_builder_private_key
COLLECTION_ID=your_collection_id
PORT=3001
```

## Creating a collection

Before running the server, you need to create a collection to store passwords. Run the setup script:
```bash
node setup-collection.js
```
Then copy your collection ID and paste it in your server.js file. 

## Running the Server

### Development
```bash
pnpm run dev
```

### Production
```bash
pnpm start
```

The server will start on the configured port (default: 3001).

## API Endpoints

### Health & Status
- `GET /ping` - Simple health check
- `GET /health` - Detailed health status
- `GET /debug/collection` - Debug collection access


### Password Management
- `POST /api/passwords` - Create a new password entry
- `GET /api/passwords/:id` - Retrieve a password entry
- `PUT /api/passwords/:id` - Update a password entry
- `DELETE /api/passwords/:id` - Delete a password entry

## Security

- All sensitive data is encrypted using Nillion's SecretVaults
- User authentication is handled via DID-based identity
- Private keys are required for all operations
- Delegation tokens are used for secure access control

## License

ISC
