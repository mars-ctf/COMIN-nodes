const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Funcție pentru încărcarea certificatului nodului
async function loadNodeCertificate() {
    try {
        const data = await fs.readFile(
            path.join(__dirname, 'config/node-certificate.json'),
            'utf8'
        );
        return JSON.parse(data);
    } catch (error) {
        console.error('Eroare la încărcarea certificatului nodului:', error);
        // Fallback la date default dacă fișierul nu există
        return {
            id: 'default' + require('crypto').randomBytes(16).toString('hex'),
            name: 'COMIN-Server-Default',
            'source-authority': 'default' + require('crypto').randomBytes(16).toString('hex'),
            'proof-certificate': '0'.repeat(4096),
            function: 'certificate-authority',
            address: 'cosmos1defaultaddressxxxxxxxxxxxxxx',
            'pub-key': 'defaultpubkey==',
            'private-key': 'defaultprivatekey=='
        };
    }
}

// Ruta principală pentru test
app.get('/', (req, res) => {
    res.send('Server COMIN API is running');
});

// API 1: /nodes - returnează informațiile nodului curent
app.get('/nodes', async (req, res) => {
    try {
        const nodeCertificate = await loadNodeCertificate();

        // Returnăm doar câmpurile publice (fără private-key)
        const { 'private-key': _, ...publicNodeData } = nodeCertificate;

        res.json({
            success: true,
            node: publicNodeData
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Eroare la încărcarea datelor nodului',
            error: error.message
        });
    }
});

// API 2: /node-live - verifică dacă nodul este live (simulat)
app.get('/node-live', async (req, res) => {
    try {
        const nodeCertificate = await loadNodeCertificate();
        const requestedId = req.query.id;

        if (!requestedId) {
            return res.status(400).json({
                success: false,
                message: 'ID nod lipsă. Folosește ?id=...'
            });
        }

        if (requestedId !== nodeCertificate.id) {
            return res.status(404).json({
                success: false,
                message: `Nodul cu ID ${requestedId} nu a fost găsit`
            });
        }

        // Simulăm status live (poate fi extins cu verificări reale)
        const isLive = true;

        res.json({
            success: true,
            nodeId: nodeCertificate.id,
            nodeName: nodeCertificate.name,
            live: isLive,
            function: nodeCertificate.function,
            address: nodeCertificate.address
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Eroare la verificarea nodului',
            error: error.message
        });
    }
});

// API 3: /node-certificate - returnează toate datele (inclusiv private-key pentru admin)
// SECURITY NOTE: În producție, această rută ar trebui securizată cu autentificare!
app.get('/node-certificate', async (req, res) => {
    try {
        // Simulare auth check (în producție, folosește middleware de auth)
        const authToken = req.headers['authorization'];
        if (!authToken || authToken !== 'Bearer admin-token') {
            return res.status(401).json({
                success: false,
                message: 'Neautorizat'
            });
        }

        const nodeCertificate = await loadNodeCertificate();
        res.json({
            success: true,
            certificate: nodeCertificate
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Eroare la încărcarea certificatului',
            error: error.message
        });
    }
});

// Pornire server
app.listen(PORT, async () => {
    console.log(`Server COMIN API is running on port ${PORT}`);

    // Verificare la start
    try {
        const nodeCertificate = await loadNodeCertificate();
        console.log(`Nod încărcat: ${nodeCertificate.name} (${nodeCertificate.id})`);
        console.log(`Funcție: ${nodeCertificate.function}`);
        console.log(`Adresă Cosmos: ${nodeCertificate.address}`);
    } catch (error) {
        console.error('Avertisment: Nodul folosește date default');
    }
});