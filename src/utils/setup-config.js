#!/usr/bin/env node

/**
 * COMIN Node Configuration Setup Utility
 * This script helps initialize a new node configuration
 */

const fs = require('fs').promises;
const path = require('path');
const readline = require('readline');
const crypto = require('crypto');

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const CONFIG_DIR = path.join(__dirname, '../config');

async function question(prompt) {
    return new Promise((resolve) => {
        rl.question(prompt, (answer) => {
            resolve(answer.trim());
        });
    });
}

function generateId() {
    return crypto.randomBytes(16).toString('hex');
}

function generateProofCertificate() {
    return '0'.repeat(4096); // Simplified for example
}

async function setupNodeCertificate() {
    console.log('\n=== COMIN Node Certificate Setup ===\n');

    const nodeName = await question('Node name (e.g., COMIN-Node-01): ');
    const nodeFunction = await question('Node function (validator/certificate-authority): ');
    const cosmosAddress = await question('Cosmos address (optional): ');

    const certificate = {
        id: generateId(),
        name: nodeName || 'COMIN-Node-Unnamed',
        data: "Initialized via setup script",
        "source-authority": await question('Source authority ID: ') || 'unknown',
        "proof-certificate": generateProofCertificate(),
        function: nodeFunction || 'validator',
        address: cosmosAddress || `cosmos1${generateId().substring(0, 40)}`,
        "pub-key": `pubkey-${generateId().substring(0, 32)}`,
        "private-key": `privkey-${generateId()}`
    };

    const certPath = path.join(CONFIG_DIR, 'node-certificate.json');
    await fs.writeFile(certPath, JSON.stringify(certificate, null, 2));

    console.log(`\n✓ Certificate created: ${certPath}`);
    console.log(`  Node ID: ${certificate.id}`);
    return certificate;
}

async function setupNeighborsConfig(nodeCertificate) {
    console.log('\n=== Neighbors Configuration ===\n');

    const config = {
        myself: {
            ...nodeCertificate,
            "private-key": undefined // Don't include private key in neighbors.json
        },
        neighbornodes: []
    };

    console.log('Add neighbor nodes (leave name empty to finish):');

    while (true) {
        const name = await question('\nNeighbor node name (or empty to finish): ');
        if (!name) break;

        const neighbor = {
            id: await question('  Node ID: ') || generateId(),
            name: name,
            data: "Added via setup",
            "source-authority": await question('  Source authority: ') || 'unknown',
            "proof-certificate": generateProofCertificate(),
            function: await question('  Function (validator/certificate-authority): ') || 'validator',
            address: await question('  Cosmos address: ') || `cosmos1${generateId().substring(0, 40)}`,
            "pub-key": await question('  Public key: ') || `pubkey-${generateId().substring(0, 32)}`,
            "api-address": await question('  API address (e.g., http://1.2.3.4:3000): ') || 'http://localhost:3000'
        };

        config.neighbornodes.push(neighbor);
        console.log(`  Added: ${name}`);
    }

    const neighborsPath = path.join(CONFIG_DIR, 'neighbors.json');
    await fs.writeFile(neighborsPath, JSON.stringify(config, null, 2));

    console.log(`\n✓ Neighbors configuration created: ${neighborsPath}`);
    console.log(`  Total neighbors: ${config.neighbornodes.length}`);
}

async function main() {
    try {
        // Ensure config directory exists
        await fs.mkdir(CONFIG_DIR, { recursive: true });

        console.log('COMIN Node Configuration Setup');
        console.log('===============================\n');

        const nodeCertificate = await setupNodeCertificate();
        await setupNeighborsConfig(nodeCertificate);

        console.log('\n✅ Setup complete!');
        console.log('\nNext steps:');
        console.log('1. Review the generated configuration files');
        console.log('2. Install dependencies: npm install');
        console.log('3. Start the node: npm start');
        console.log('4. Test API: http://localhost:3000/nodes');

    } catch (error) {
        console.error('Setup failed:', error.message);
    } finally {
        rl.close();
    }
}

// Run if called directly
if (require.main === module) {
    main();
}

module.exports = { setupNodeCertificate, setupNeighborsConfig };