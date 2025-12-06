const crypto = require('crypto');
const fs = require('fs').promises;
const path = require('path');
const EC = require('elliptic').ec;
const { bech32 } = require('bech32');

console.log("=== CREARE CERTIFICAT NOD NOU ===");
console.log("================================\n");

const ec = new EC('secp256k1');

// Funcție pentru citirea datelor din fișiere text
async function readConfigData() {
    const configDir = path.join(__dirname, '../config');

    const data = {
        name: "COMIN-Validator-Default",
        cnp: "0000000000000",
        validator: "true",
        data: "reserved-for-future-use"
    };

    try {
        // Citește name.txt
        const namePath = path.join(configDir, 'name.txt');
        try {
            data.name = (await fs.readFile(namePath, 'utf8')).trim();
            console.log(`✓ Nume citit: ${data.name}`);
        } catch {
            console.log(`⚠️  Fișier name.txt negăsit, folosesc: ${data.name}`);
        }

        // Citește cnp.txt
        const cnpPath = path.join(configDir, 'cnp.txt');
        try {
            data.cnp = (await fs.readFile(cnpPath, 'utf8')).trim();
            console.log(`✓ CNP citit: ${data.cnp}`);
        } catch {
            console.log(`⚠️  Fișier cnp.txt negăsit, folosesc: ${data.cnp}`);
        }

        // Citește validator.txt
        const validatorPath = path.join(configDir, 'validator.txt');
        try {
            data.validator = (await fs.readFile(validatorPath, 'utf8')).trim();
            console.log(`✓ Validator: ${data.validator}`);
        } catch {
            console.log(`⚠️  Fișier validator.txt negăsit, folosesc: ${data.validator}`);
        }

        // Citește data.txt
        const dataPath = path.join(configDir, 'data.txt');
        try {
            data.data = (await fs.readFile(dataPath, 'utf8')).trim();
            console.log(`✓ Data: ${data.data}`);
        } catch {
            console.log(`⚠️  Fișier data.txt negăsit, folosesc: ${data.data}`);
        }

    } catch (error) {
        console.error(`❌ Eroare la citirea configurării: ${error.message}`);
    }

    return data;
}

// Funcție pentru semnarea datelor cu cheia privată
async function signData(data, privateKeyBase64) {
    try {
        const privateKeyBuffer = Buffer.from(privateKeyBase64, 'base64');
        const privateKeyHex = privateKeyBuffer.toString('hex');

        // Creează keypair din cheia privată
        const keyPair = ec.keyFromPrivate(privateKeyHex, 'hex');

        // Creează hash-ul datelor
        const dataHash = crypto.createHash('sha256').update(data).digest();

        // Semnează hash-ul
        const signature = keyPair.sign(dataHash);

        // Convert semnătura la DER format (standard)
        const signatureDer = signature.toDER('hex');

        return {
            signature: signatureDer,
            publicKey: keyPair.getPublic(true, 'hex') // compressed public key
        };

    } catch (error) {
        console.error(`❌ Eroare la semnare: ${error.message}`);
        throw error;
    }
}

// Funcție pentru validarea CNP-ului
function validateCNP(cnp) {
    if (!cnp || typeof cnp !== 'string') {
        return { valid: false, error: "CNP lipsă sau nu este string" };
    }

    if (cnp.length !== 13) {
        return { valid: false, error: "CNP trebuie să aibă 13 cifre" };
    }

    if (!/^\d+$/.test(cnp)) {
        return { valid: false, error: "CNP trebuie să conțină doar cifre" };
    }

    return { valid: true };
}

async function main() {
    try {
        // 1. Încarcă certificatul CA (nodul 1)
        console.log("\n1. 📋 ÎNCĂRCARE CERTIFICAT CA...");
        const caCertPath = path.join(__dirname, '../config/node-certificate.json');

        let caCertificate;
        try {
            const caData = await fs.readFile(caCertPath, 'utf8');
            caCertificate = JSON.parse(caData);
            console.log(`   ✓ Certificat CA încărcat: ${caCertificate.name}`);
            console.log(`   ✓ ID CA: ${caCertificate.id}`);
            console.log(`   ✓ Adresă CA: ${caCertificate.address}`);
        } catch (error) {
            console.error(`❌ Eroare la încărcarea certificatului CA: ${error.message}`);
            process.exit(1);
        }

        // 2. Citește datele de configurare
        console.log("\n2. 📄 CITIRE DATE CONFIGURARE...");
        const configData = await readConfigData();

        // Validare CNP
        const cnpValidation = validateCNP(configData.cnp);
        if (!cnpValidation.valid) {
            console.error(`❌ CNP invalid: ${cnpValidation.error}`);
            console.log(`   CNP furnizat: ${configData.cnp}`);
            process.exit(1);
        }
        console.log(`   ✓ CNP valid: ${configData.cnp}`);

        // 3. Generează chei pentru noul nod
        console.log("\n3. 🔑 GENERARE CHEI PENTRU NOD NOU...");

        const newNodeKeyPair = ec.genKeyPair();
        const newPrivateKeyHex = newNodeKeyPair.getPrivate('hex').padStart(64, '0');
        const newPublicKeyCompressed = newNodeKeyPair.getPublic(true, 'hex');

        // Generează adresă comin1...
        const pubKeyBuffer = Buffer.from(newPublicKeyCompressed, 'hex');
        const sha256Hash = crypto.createHash('sha256').update(pubKeyBuffer).digest();
        const ripemd160Hash = crypto.createHash('ripemd160').update(sha256Hash).digest();
        const words = bech32.toWords(ripemd160Hash);
        const newCominAddress = bech32.encode('comin', words);

        console.log(`   ✓ Adresă generată: ${newCominAddress}`);
        console.log(`   ✓ Cheie publică: ${newPublicKeyCompressed.substring(0, 16)}...`);

        // 4. Creează payload-ul pentru semnare
        console.log("\n4. 📝 CREARE PAYLOAD PENTRU SEMNARE...");

        const newNodeId = crypto.randomBytes(16).toString('hex');

        const payloadToSign = {
            name: configData.name,
            CNP: configData.cnp,
            validator: configData.validator === "true",
            data: configData.data
        };

        const payloadJson = JSON.stringify(payloadToSign, null, 2);
        const payloadBase64 = Buffer.from(payloadJson).toString('base64');

        console.log(`   ✓ Payload creat:`);
        console.log(`     - Nume: ${configData.name}`);
        console.log(`     - CNP: ${configData.cnp}`);
        console.log(`     - Validator: ${configData.validator}`);
        console.log(`     - Data: ${configData.data}`);
        console.log(`   ✓ Payload Base64: ${payloadBase64.substring(0, 50)}...`);

        // 5. Semnează payload-ul cu cheia privată a CA
        console.log("\n5. 🖋️  SEMNARE CU CHEIA PRIVATĂ A CA...");

        const signatureResult = await signData(payloadBase64, caCertificate['private-key']);

        console.log(`   ✓ Semnătură creată: ${signatureResult.signature.substring(0, 32)}...`);
        console.log(`   ✓ Lungime semnătură: ${signatureResult.signature.length} caractere hex`);

        // 6. Creează proof-certificate
        console.log("\n6. 🛡️  CREARE PROOF-CERTIFICATE...");

        const proofData = {
            version: "1.0",
            issuer: {
                id: caCertificate.id,
                name: caCertificate.name,
                address: caCertificate.address,
                "pub-key": caCertificate['pub-key']
            },
            payload: payloadBase64,
            signature: signatureResult.signature,
            publicKey: signatureResult.publicKey,
            timestamp: new Date().toISOString(),
            algorithm: "secp256k1-sha256",
            encoding: "base64"
        };

        const proofJson = JSON.stringify(proofData);
        let proofHex = Buffer.from(proofJson).toString('hex');

        // Completează până la exact 4096 caractere hex
        const neededZeros = 4096 - proofHex.length;
        if (neededZeros > 0) {
            proofHex += '0'.repeat(neededZeros);
        } else if (neededZeros < 0) {
            proofHex = proofHex.substring(0, 4096);
        }

        console.log(`   ✓ Proof creat`);
        console.log(`   ✓ Lungime proof: ${proofHex.length}/4096 caractere hex`);
        console.log(`   ✓ Primele 64 caractere: ${proofHex.substring(0, 64)}...`);

        // 7. Creează certificatul final pentru nodul nou
        console.log("\n7. 📄 CREARE CERTIFICAT FINAL...");

        const newNodeCertificate = {
            id: newNodeId,
            name: configData.name,
            "source-authority": caCertificate.id, // ID-ul real din CA
            "proof-certificate": proofHex,
            function: configData.validator === "true" ? "validator" : "observer",
            address: newCominAddress,
            "pub-key": Buffer.from(newPublicKeyCompressed, 'hex').toString('base64'),
            "private-key": Buffer.from(newPrivateKeyHex, 'hex').toString('base64'),
            metadata: {
                cnp: configData.cnp,
                data: configData.data,
                created: new Date().toISOString(),
                issuer: caCertificate.name
            }
        };

        // 8. Salvează certificatul
        console.log("\n8. 💾 SALVARE CERTIFICAT...");

        const outputPath = path.join(__dirname, '../config/node-certificate-new.json');
        await fs.writeFile(outputPath, JSON.stringify(newNodeCertificate, null, 2));

        // 9. Salvează și payload-ul separat pentru verificare
        const payloadPath = path.join(__dirname, '../config/payload-signed.json');
        await fs.writeFile(payloadPath, JSON.stringify({
            payload: payloadToSign,
            payloadBase64: payloadBase64,
            signature: signatureResult.signature,
            timestamp: proofData.timestamp
        }, null, 2));

        console.log("\n" + "=".repeat(50));
        console.log("✅ CERTIFICAT CREAT CU SUCCES!");
        console.log("=".repeat(50));

        console.log("\n📁 FIȘIERE CREATE:");
        console.log(`   • ${outputPath}`);
        console.log(`   • ${payloadPath}`);

        console.log("\n📋 DATE NOD NOU:");
        console.log(`   🔑 ID: ${newNodeId}`);
        console.log(`   📛 Nume: ${configData.name}`);
        console.log(`   📍 Adresă: ${newCominAddress}`);
        console.log(`   ⚙️  Funcție: ${newNodeCertificate.function}`);
        console.log(`   🏛️  Autoritate: ${caCertificate.name}`);
        console.log(`   📅 Data emitere: ${proofData.timestamp}`);

        console.log("\n🔐 DATE SECURITATE:");
        console.log(`   • Cheia privată este inclusă în certificat`);
        console.log(`   • Proof-certificate semnat digital de CA`);
        console.log(`   • Lungime proof: 4096 caractere hex`);

        console.log("\n⚠️  INSTRUCȚIUNI:");
        console.log(`   1. Dă fișierul 'node-certificate-new.json' noului nod`);
        console.log(`   2. Păstrează 'payload-signed.json' pentru verificare`);
        console.log(`   3. Cheia privată este CONFIDENȚIALĂ!`);
        console.log(`   4. Verifică cu: node src/scripts/verifyNodeCertificate.js`);

        console.log("\n" + "=".repeat(50));

    } catch (error) {
        console.error("\n❌ EROARE LA CREARE CERTIFICAT:");
        console.error(`   Mesaj: ${error.message}`);
        if (error.stack) {
            console.error(`   Stack: ${error.stack.split('\n')[1]}`);
        }
        process.exit(1);
    }
}

// Rulează scriptul
main();
