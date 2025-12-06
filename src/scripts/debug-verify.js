const fs = require('fs').promises;
const path = require('path');

async function debug() {
    console.log("=== DEBUG VERIFICARE ===\n");

    // 1. Calea către certificatul nou
    const newCertPath = path.join(__dirname, '../config/node-certificate-new.json');
    console.log("1. Cale certificat nou:", newCertPath);

    try {
        const newCertData = await fs.readFile(newCertPath, 'utf8');
        const newCert = JSON.parse(newCertData);
        console.log("✓ Certificat nou încărcat");
        console.log("  ID:", newCert.id);
        console.log("  Source Authority:", newCert["source-authority"]);
        console.log("  Proof length:", newCert["proof-certificate"]?.length || 0);
    } catch (error) {
        console.log("✗ Eroare la încărcarea certificatului nou:", error.message);
    }

    // 2. Calea către certificatul CA
    const caCertPath = path.join(__dirname, '../config/node-certificate.json');
    console.log("\n2. Cale certificat CA:", caCertPath);

    try {
        const caCertData = await fs.readFile(caCertPath, 'utf8');
        const caCert = JSON.parse(caCertData);
        console.log("✓ Certificat CA încărcat");
        console.log("  ID:", caCert.id);
        console.log("  Nume:", caCert.name);
    } catch (error) {
        console.log("✗ Eroare la încărcarea certificatului CA:", error.message);
    }

    // 3. Verifică dacă ID-urile se potrivesc
    console.log("\n3. Verificare potrivire ID-uri...");
    try {
        const newCertData = await fs.readFile(newCertPath, 'utf8');
        const caCertData = await fs.readFile(caCertPath, 'utf8');

        const newCert = JSON.parse(newCertData);
        const caCert = JSON.parse(caCertData);

        console.log("  New Cert Source Authority:", newCert["source-authority"]);
        console.log("  CA Cert ID:", caCert.id);
        console.log("  Se potrivesc?", newCert["source-authority"] === caCert.id);

        if (newCert["source-authority"] !== caCert.id) {
            console.log("⚠️  ATENȚIE: ID-urile NU se potrivesc!");
            console.log("   Modifică în node-certificate-new.json:");
            console.log(`   "source-authority": "${caCert.id}"`);
        }

    } catch (error) {
        console.log("✗ Eroare la verificare:", error.message);
    }
}

debug();