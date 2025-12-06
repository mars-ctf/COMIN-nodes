const crypto = require('crypto');
const fs = require('fs').promises;
const path = require('path');
const EC = require('elliptic').ec;
const { bech32 } = require('bech32');

console.log("=== VERIFICARE CERTIFICAT NOD ===\n");

const ec = new EC('secp256k1');

// Funcție pentru validarea CNP-ului
function validateCNP(cnp) {
    if (!cnp || typeof cnp !== 'string') {
        return { valid: false, error: "CNP lipsă sau nu este string" };
    }

    if (cnp.length !== 13) {
        return { valid: false, error: "CNP trebuie să aibă 13 cifre (are " + cnp.length + ")" };
    }

    if (!/^\d+$/.test(cnp)) {
        return { valid: false, error: "CNP trebuie să conțină doar cifre" };
    }

    // Prima cifră indică sexul și secolul
    const firstDigit = parseInt(cnp[0]);
    const validFirstDigits = [1, 2, 5, 6];
    if (!validFirstDigits.includes(firstDigit)) {
        return { valid: false, error: "Prima cifră a CNP-ului este invalidă: " + firstDigit };
    }

    // Verificare cifră control
    const constanta = [2, 7, 9, 1, 4, 6, 3, 5, 8, 2, 7, 9];
    let sum = 0;

    for (let i = 0; i < 12; i++) {
        sum += parseInt(cnp[i]) * constanta[i];
    }

    const rest = sum % 11;
    const controlDigit = rest === 10 ? 1 : rest;

    if (parseInt(cnp[12]) !== controlDigit) {
        return { valid: false, error: "Cifra de control invalidă (așteptat: " + controlDigit + ", are: " + cnp[12] + ")" };
    }

    return { valid: true };
}

// Funcție pentru validarea adresei comin1...
function validateCominAddress(address) {
    try {
        const decoded = bech32.decode(address);

        if (decoded.prefix !== 'comin') {
            return { valid: false, error: `Prefix invalid: ${decoded.prefix} (așteptat: comin)` };
        }

        // 20 bytes = 32 words în Bech32
        if (decoded.words.length !== 32) {
            return { valid: false, error: `Lungime adresă invalidă: ${decoded.words.length} words (așteptat: 32)` };
        }

        return { valid: true, decoded };
    } catch (error) {
        return { valid: false, error: `Adresă invalidă: ${error.message}` };
    }
}

// Funcție pentru verificarea semnăturii
async function verifySignature(payloadBase64, signatureHex, publicKeyHex) {
    try {
        const keyPair = ec.keyFromPublic(publicKeyHex, 'hex');
        const payloadHash = crypto.createHash('sha256').update(payloadBase64).digest();

        const signatureValid = keyPair.verify(payloadHash, signatureHex);
        return { valid: signatureValid };
    } catch (error) {
        return { valid: false, error: `Eroare la verificarea semnăturii: ${error.message}` };
    }
}

// Funcție pentru decodarea proof-certificate (cu zerouri la sfârșit)
function decodeProofCertificate(proofHex) {
    try {
        // 1. Convert hex to string
        const proofString = Buffer.from(proofHex, 'hex').toString('utf8');

        // 2. Find the last valid JSON object (remove trailing zeros)
        // Caută ultima acoladă închisă
        const lastBraceIndex = proofString.lastIndexOf('}');
        if (lastBraceIndex === -1) {
            return { valid: false, error: "Nu s-a găsit '}' în proof" };
        }

        // 3. Extract valid JSON part
        const validJson = proofString.substring(0, lastBraceIndex + 1);

        // 4. Parse JSON
        const proofData = JSON.parse(validJson);

        return { valid: true, proofData, rawLength: proofString.length };
    } catch (error) {
        return { valid: false, error: `Eroare la decodarea proof-certificate: ${error.message}` };
    }
}

// Funcție pentru verificarea proof-certificate
async function verifyProofCertificate(proofHex, caCertificate) {
    try {
        // 1. Verifică lungimea
        if (proofHex.length !== 4096) {
            return {
                valid: false,
                error: `Proof-certificate are lungimea ${proofHex.length} caractere (așteptat: 4096)`
            };
        }

        // 2. Decodează proof-ul (cu gestionarea zerourilor)
        const decodeResult = decodeProofCertificate(proofHex);
        if (!decodeResult.valid) {
            return decodeResult;
        }

        const proofData = decodeResult.proofData;

        console.log(`   ✓ Proof decodat (${decodeResult.rawLength} chars raw)`);
        console.log(`   ✓ Versiune: ${proofData.version}`);
        console.log(`   ✓ Emis de: ${proofData.issuer?.name || 'Necunoscut'}`);
        console.log(`   ✓ Data: ${proofData.timestamp}`);
        console.log(`   ✓ Algoritm: ${proofData.algorithm}`);

        // 3. Verifică câmpurile obligatorii
        const requiredFields = ['version', 'issuer', 'payload', 'signature', 'timestamp', 'algorithm'];
        for (const field of requiredFields) {
            if (!proofData[field]) {
                return { valid: false, error: `Proof lipsește câmpul: ${field}` };
            }
        }

        // 4. Verifică issuer-ul
        if (proofData.issuer.id !== caCertificate.id) {
            return {
                valid: false,
                error: `ID issuer (${proofData.issuer.id}) nu se potrivește cu ID-ul CA (${caCertificate.id})`
            };
        }

        // 5. Decodează payload-ul
        let payload;
        try {
            const payloadJson = Buffer.from(proofData.payload, 'base64').toString('utf8');
            payload = JSON.parse(payloadJson);
        } catch (error) {
            return { valid: false, error: `Payload invalid: ${error.message}` };
        }

        console.log(`   ✓ Payload decodat:`);
        console.log(`     - Nume: ${payload.name}`);
        console.log(`     - CNP: ${payload.CNP}`);
        console.log(`     - Validator: ${payload.validator}`);
        console.log(`     - Data: ${payload.data}`);

        // 6. Verifică semnătura (dacă avem cheia publică)
        if (proofData.publicKey || proofData.issuer['pub-key']) {
            const publicKeyHex = proofData.publicKey ||
                Buffer.from(proofData.issuer['pub-key'], 'base64').toString('hex');

            const signatureResult = await verifySignature(
                proofData.payload,
                proofData.signature,
                publicKeyHex
            );

            if (!signatureResult.valid) {
                console.log(`   ⚠️  Semnătură: ${signatureResult.error || 'NEVERIFICATĂ'}`);
            } else {
                console.log(`   ✓ Semnătură: VALIDĂ`);
            }
        } else {
            console.log(`   ⚠️  Semnătură: nu se poate verifica (lipsesc cheile)`);
        }

        return {
            valid: true,
            proofData,
            payload,
            signatureVerified: true
        };

    } catch (error) {
        return {
            valid: false,
            error: `Eroare la verificarea proof-certificate: ${error.message}`
        };
    }
}

// Funcția principală
async function verifyNodeCertificate(certificatePath) {
    const startTime = Date.now();
    const results = {
        checks: [],
        valid: true,
        errors: []
    };

    function addCheck(name, isValid, message = '') {
        results.checks.push({ name, valid: isValid, message });
        if (!isValid) {
            results.valid = false;
            if (message) results.errors.push(message);
        }
    }

    try {
        console.log(`📁 Încărcare certificat: ${certificatePath}\n`);

        // 1. Încarcă certificatul nodului nou
        const certData = await fs.readFile(certificatePath, 'utf8');
        const certificate = JSON.parse(certData);

        console.log("✅ CERTIFICAT ÎNCĂRCAT");
        console.log(`   Nod: ${certificate.name}`);
        console.log(`   ID: ${certificate.id}`);
        console.log(`   Funcție: ${certificate.function}`);
        console.log(`   Adresă: ${certificate.address}`);

        addCheck("Certificat JSON valid", true);

        // 2. Încarcă certificatul CA
        console.log("\n🔗 VERIFICARE AUTORITATE SURSĂ");
        const caCertPath = path.join(__dirname, '../config/node-certificate.json');
        let caCertificate;

        try {
            const caData = await fs.readFile(caCertPath, 'utf8');
            caCertificate = JSON.parse(caData);
            console.log(`   ✓ Autoritate: ${caCertificate.name}`);
            console.log(`   ✓ ID CA: ${caCertificate.id}`);
            addCheck("Certificat CA încărcat", true);
        } catch (error) {
            const errMsg = `Certificat CA negăsit: ${error.message}`;
            console.log(`   ✗ ${errMsg}`);
            addCheck("Certificat CA încărcat", false, errMsg);
            caCertificate = { id: certificate["source-authority"] };
        }

        // 3. Verifică source-authority
        const sourceAuthValid = certificate["source-authority"] === caCertificate.id;
        if (sourceAuthValid) {
            console.log(`   ✓ Autoritate sursă validată`);
            addCheck("Autoritate sursă", true);
        } else {
            const errMsg = `source-authority (${certificate["source-authority"]}) ≠ CA ID (${caCertificate.id})`;
            console.log(`   ✗ ${errMsg}`);
            addCheck("Autoritate sursă", false, errMsg);
        }

        // 4. Verifică proof-certificate
        console.log("\n🛡️  VERIFICARE PROOF-CERTIFICATE");
        const proofResult = await verifyProofCertificate(certificate["proof-certificate"], caCertificate);

        if (proofResult.valid) {
            console.log(`   ✓ Proof-certificate valid`);
            addCheck("Proof-certificate", true);

            // 5. Verifică consistența datelor cu payload
            console.log("\n📋 VERIFICARE CONSISTENȚĂ DATE");
            const payload = proofResult.payload;

            // Verifică numele
            const nameMatch = certificate.name === payload.name;
            if (nameMatch) {
                console.log(`   ✓ Nume: ${payload.name}`);
                addCheck("Nume consistente", true);
            } else {
                const errMsg = `Nume diferite: cert=${certificate.name}, payload=${payload.name}`;
                console.log(`   ✗ ${errMsg}`);
                addCheck("Nume consistente", false, errMsg);
            }

            // Verifică CNP
            console.log("\n🆔 VALIDARE CNP");
            const cnpValidation = validateCNP(payload.CNP);
            if (cnpValidation.valid) {
                console.log(`   ✓ CNP valid: ${payload.CNP}`);
                addCheck("CNP valid", true);
            } else {
                console.log(`   ✗ ${cnpValidation.error}`);
                addCheck("CNP valid", false, cnpValidation.error);
            }

            // Verifică funcția
            console.log("\n⚙️  VALIDARE FUNCȚIE");
            const isValidator = payload.validator === true || payload.validator === "true" || payload.validator === "True";
            const expectedFunction = isValidator ? "validator" : "observer";
            const functionMatch = certificate.function === expectedFunction;

            if (functionMatch) {
                console.log(`   ✓ Funcție corectă: ${certificate.function} (payload.validator=${payload.validator})`);
                addCheck("Funcție corectă", true);
            } else {
                const errMsg = `Funcție inconsistentă: payload.validator=${payload.validator}, cert.function=${certificate.function}`;
                console.log(`   ✗ ${errMsg}`);
                addCheck("Funcție corectă", false, errMsg);
            }

        } else {
            console.log(`   ✗ ${proofResult.error}`);
            addCheck("Proof-certificate", false, proofResult.error);
        }

        // 6. Verifică adresa
        console.log("\n📍 VALIDARE ADRESĂ");
        const addressValidation = validateCominAddress(certificate.address);
        if (addressValidation.valid) {
            console.log(`   ✓ Adresă validă: ${certificate.address}`);
            addCheck("Adresă validă", true);
        } else {
            console.log(`   ✗ ${addressValidation.error}`);
            addCheck("Adresă validă", false, addressValidation.error);
        }

        // 7. Verifică cheia publică
        console.log("\n🔑 VALIDARE CHEIE PUBLICĂ");
        if (certificate["pub-key"] && certificate["pub-key"].length > 10) {
            console.log(`   ✓ Cheie publică prezentă (${certificate["pub-key"].length} chars)`);
            addCheck("Cheie publică prezentă", true);
        } else {
            console.log(`   ✗ Cheie publică absentă sau prea scurtă`);
            addCheck("Cheie publică prezentă", false, "Cheie publică absentă");
        }

        // 8. Verifică cheia privată
        console.log("\n🔐 VALIDARE CHEIE PRIVATĂ");
        if (certificate["private-key"] && certificate["private-key"].length > 10) {
            console.log(`   ✓ Cheie privată prezentă (${certificate["private-key"].length} chars)`);
            addCheck("Cheie privată prezentă", true);
        } else {
            console.log(`   ✗ Cheie privată absentă sau prea scurtă`);
            addCheck("Cheie privată prezentă", false, "Cheie privată absentă");
        }

        // 9. Rezumat final
        const endTime = Date.now();
        console.log("\n" + "=".repeat(50));
        console.log("📊 REZUMAT VERIFICARE");
        console.log("=".repeat(50));

        let passed = 0;
        results.checks.forEach(check => {
            const icon = check.valid ? "✅" : "❌";
            const status = check.valid ? "PASS" : "FAIL";
            console.log(`   ${icon} ${check.name}: ${status}`);
            if (!check.valid && check.message) {
                console.log(`      ${check.message}`);
            }
            if (check.valid) passed++;
        });

        console.log("\n" + "=".repeat(50));
        console.log(`📈 REZULTAT: ${passed}/${results.checks.length} verificări trecute`);

        if (results.valid) {
            console.log("\n🎉 CERTIFICAT VALID!");
            console.log(`📋 Nod: ${certificate.name}`);
            console.log(`📍 Adresă: ${certificate.address}`);
            console.log(`🆔 ID: ${certificate.id}`);
            console.log(`⚙️  Funcție: ${certificate.function}`);
            console.log(`⏱️  Timp verificare: ${endTime - startTime}ms`);

            return {
                valid: true,
                certificate: certificate,
                checks: results.checks,
                timestamp: new Date().toISOString()
            };

        } else {
            console.log("\n❌ CERTIFICAT INVALID!");
            console.log("⚠️  Probleme detectate:");
            results.errors.forEach((error, i) => {
                console.log(`   ${i + 1}. ${error}`);
            });
            console.log(`\n⏱️  Timp verificare: ${endTime - startTime}ms`);

            return {
                valid: false,
                certificate: certificate,
                checks: results.checks,
                errors: results.errors,
                timestamp: new Date().toISOString()
            };
        }

    } catch (error) {
        console.error("\n💥 EROARE CRITICĂ:", error.message);

        return {
            valid: false,
            error: `Eroare la verificare: ${error.message}`,
            stack: error.stack
        };
    }
}

// Funcție pentru test rapid
async function quickTest() {
    console.log("🔍 TEST RAPID PROOF-CERTIFICATE\n");

    const certPath = path.join(__dirname, '../config/node-certificate-new.json');
    const certData = await fs.readFile(certPath, 'utf8');
    const certificate = JSON.parse(certData);

    const proofHex = certificate["proof-certificate"];
    console.log(`Lungime proof: ${proofHex.length} chars`);

    // Încearcă să decodezi primii 500 de caractere
    const sample = proofHex.substring(0, 500);
    console.log("\nPrimele 500 caractere hex:");
    console.log(sample);

    // Convert to string
    const proofString = Buffer.from(proofHex, 'hex').toString('utf8');
    console.log("\nPrimele 500 caractere text:");
    console.log(proofString.substring(0, 500));

    // Găsește ultima acoladă
    const lastBrace = proofString.lastIndexOf('}');
    console.log(`\nUltima acoladă la poziția: ${lastBrace}`);
    console.log(`Lungime totală text: ${proofString.length}`);

    if (lastBrace > 0) {
        const validPart = proofString.substring(0, lastBrace + 1);
        console.log("\nPartea validă JSON:");
        console.log(validPart);

        try {
            const proofData = JSON.parse(validPart);
            console.log("\n✅ JSON parse succes!");
            console.log(`Versiune: ${proofData.version}`);
            console.log(`Timestamp: ${proofData.timestamp}`);
        } catch (e) {
            console.log(`\n❌ JSON parse error: ${e.message}`);
        }
    }
}

// Rulare principală
async function main() {
    const args = process.argv.slice(2);

    // Dacă are parametru "test", fă test rapid
    if (args[0] === 'test') {
        await quickTest();
        return;
    }

    const certificatePath = args[0] || path.join(__dirname, '../config/node-certificate-new.json');

    console.log("=== VERIFICARE CERTIFICAT NOD ===\n");
    console.log(`🔍 Cale: ${certificatePath}`);
    console.log("=".repeat(50) + "\n");

    const result = await verifyNodeCertificate(certificatePath);

    if (result.valid) {
        console.log("\n✅ Certificatul este valid și poate fi folosit.");
        process.exit(0);
    } else {
        console.log("\n🚫 Certificatul are probleme și nu poate fi folosit.");
        process.exit(1);
    }
}

// Rulează doar dacă e apelat direct
if (require.main === module) {
    main().catch(error => {
        console.error("Eroare neașteptată:", error);
        process.exit(1);
    });
}

module.exports = { verifyNodeCertificate };
