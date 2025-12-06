const EC = require('elliptic').ec;
const crypto = require('crypto');
const { bech32 } = require('bech32');

// Inițializează curba secp256k1 (aceeași folosită de Bitcoin, Ethereum, Cosmos)
const ec = new EC('secp256k1');

function generateCosmosKeys() {
    // 1. Generează perechea de chei
    const keyPair = ec.genKeyPair();

    // 2. Cheia privată (32 bytes hex)
    const privateKeyHex = keyPair.getPrivate('hex').padStart(64, '0');

    // 3. Cheia publică (compressed, 33 bytes)
    const publicKeyCompressed = keyPair.getPublic(true, 'hex');

    // 4. Hash SHA256 + RIPEMD160 pentru adresă
    const pubKeyBuffer = Buffer.from(publicKeyCompressed, 'hex');
    const sha256Hash = crypto.createHash('sha256').update(pubKeyBuffer).digest();
    const ripemd160Hash = crypto.createHash('ripemd160').update(sha256Hash).digest();

    // 5. Adresă Bech32 (cosmos1...)
    const words = bech32.toWords(ripemd160Hash);
    const cosmosAddress = bech32.encode('cosmos', words);

    // 6. Adresă Bech32 pentru COMIN (comin1...)
    const cominAddress = bech32.encode('comin', words);

    return {
        // Pentru node-certificate.json
        privateKey: Buffer.from(privateKeyHex, 'hex').toString('base64'),
        publicKey: Buffer.from(publicKeyCompressed, 'hex').toString('base64'),
        address: cosmosAddress,

        // Pentru verificare
        privateKeyHex: privateKeyHex,
        publicKeyHex: publicKeyCompressed,
        cominAddress: cominAddress,

        // Format pentru fișier
        forConfigFile: {
            id: crypto.randomBytes(16).toString('hex'), // 32 chars hex
            name: "COMIN-Server-01",
            "source-authority": crypto.randomBytes(16).toString('hex'),
            "proof-certificate": "0".repeat(4096),
            "function": "certificate-authority",
            "address": cosmosAddress,
            "pub-key": Buffer.from(publicKeyCompressed, 'hex').toString('base64'),
            "private-key": Buffer.from(privateKeyHex, 'hex').toString('base64')
        }
    };
}

// Rulare
try {
    console.log("=== GENERARE CHEI COSMOS (secp256k1) ===\n");

    const keys = generateCosmosKeys();

    console.log("1. ADRESE:");
    console.log(`   Cosmos: ${keys.address}`);
    console.log(`   COMIN:  ${keys.cominAddress}`);

    console.log("\n2. CHEI (Base64 - pentru node-certificate.json):");
    console.log(`   pub-key:        "${keys.publicKey}"`);
    console.log(`   private-key:    "${keys.privateKey}"`);

    console.log("\n3. CHEI (Hex - pentru verificare):");
    console.log(`   Public Key Hex: ${keys.publicKeyHex}`);
    console.log(`   Private Key Hex: ${keys.privateKeyHex.substring(0, 16)}... (trunchiat)`);

    console.log("\n4. ID GENERAT:");
    console.log(`   id: "${keys.forConfigFile.id}"`);

    console.log("\n=== CONȚINUT PENTRU node-certificate.json ===");
    console.log(JSON.stringify(keys.forConfigFile, null, 2));

    console.log("\n⚠️  Salvează cheia privată într-un loc sigur!");
    console.log("⚠️  Nu partaja niciodată cheia privată!");

} catch (error) {
    console.error("Eroare la generarea cheilor:", error.message);
}