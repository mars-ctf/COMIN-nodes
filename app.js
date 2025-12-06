const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const axios = require('axios');
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Base directory
const BASE_DIR = __dirname;

// Funcție pentru încărcarea certificatului nodului
async function loadNodeCertificate() {
    try {
        const certPath = path.join(BASE_DIR, 'src/config/node-certificate.json');
        const data = await fs.readFile(certPath, 'utf8');
        return JSON.parse(data);
    } catch (error) {
        console.error('Eroare la încărcarea certificatului nodului:', error.message);

        // Fallback to example if exists
        try {
            const examplePath = path.join(BASE_DIR, 'src/config/node-certificate.example.json');
            const exampleData = await fs.readFile(examplePath, 'utf8');
            console.log('Folosesc fișierul exemplu. Actualizează cu date reale!');
            return JSON.parse(exampleData);
        } catch (exampleError) {
            // Ultimate fallback
            return {
                id: 'default-' + require('crypto').randomBytes(8).toString('hex'),
                name: 'COMIN-Server-Default',
                'source-authority': 'default-authority',
                'proof-certificate': '0'.repeat(100),
                function: 'certificate-authority',
                address: 'cosmos1defaultaddress',
                'pub-key': 'defaultpubkey==',
                'private-key': 'defaultprivatekey=='
            };
        }
    }
}

// Funcție pentru încărcarea vecinilor
async function loadNeighbors() {
    try {
        const neighborsPath = path.join(BASE_DIR, 'src/config/neighbors.json');
        let data = await fs.readFile(neighborsPath, 'utf8');

        // Elimină BOM dacă există
        if (data.charCodeAt(0) === 0xFEFF) {
            data = data.slice(1);
        }

        const neighbors = JSON.parse(data);

        // Asigură-te că myself există
        if (!neighbors.myself) {
            neighbors.myself = await loadNodeCertificate();
        }

        // Asigură-te că neighbornodes există
        if (!neighbors.neighbornodes) {
            neighbors.neighbornodes = [];
        }

        console.log(`Vecini găsiți: ${neighbors.neighbornodes.length} noduri`);
        return neighbors;
    } catch (error) {
        console.error('Eroare la încărcarea vecinilor:', error.message);

        // Try example file
        try {
            const examplePath = path.join(BASE_DIR, 'src/config/neighbors.example.json');
            const exampleData = await fs.readFile(examplePath, 'utf8');
            console.log('Folosesc fișierul exemplu pentru vecini. Actualizează cu date reale!');
            return JSON.parse(exampleData);
        } catch (exampleError) {
            return {
                myself: await loadNodeCertificate(),
                neighbornodes: []
            };
        }
    }
}

// Funcție pentru verificarea unui nod
async function checkNodeLive(node) {
    const startTime = Date.now();
    try {
        const apiAddress = node['api-address'] || node.apiAddress;
        if (!apiAddress) {
            console.warn(`Nodul ${node.name} nu are adresă API`);
            return { ...node, live: false, lastChecked: new Date().toISOString() };
        }

        // Adăugăm protocol dacă lipsește
        let url = apiAddress.startsWith('http') ? apiAddress : `http://${apiAddress}`;

        // Adăugăm endpoint-ul pentru verificare
        if (!url.endsWith('/')) url += '/';
        const checkUrl = url + 'node-live?id=' + node.id;

        const response = await axios.get(checkUrl, { timeout: 5000 });

        if (response.data.success && response.data.live) {
            return {
                ...node,
                live: true,
                lastChecked: new Date().toISOString(),
                responseTime: Date.now() - startTime
            };
        } else {
            return {
                ...node,
                live: false,
                lastChecked: new Date().toISOString(),
                error: 'Nodul a răspuns dar nu este live'
            };
        }
    } catch (error) {
        return {
            ...node,
            live: false,
            lastChecked: new Date().toISOString(),
            error: error.message || 'Eroare de conexiune'
        };
    }
}

// Funcție pentru verificarea tuturor nodurilor
async function checkAllNodes() {
    try {
        const neighbors = await loadNeighbors();
        const checkPromises = neighbors.neighbornodes.map(node => checkNodeLive(node));

        const results = await Promise.allSettled(checkPromises);

        const liveNodes = results
            .filter(result => result.status === 'fulfilled' && result.value.live)
            .map(result => result.value);

        // Salvăm rezultatele
        await saveLiveNodes(liveNodes);

        return {
            success: true,
            totalChecked: neighbors.neighbornodes.length,
            liveCount: liveNodes.length,
            liveNodes: liveNodes,
            timestamp: new Date().toISOString()
        };
    } catch (error) {
        console.error('Eroare la verificarea nodurilor:', error.message);
        return {
            success: false,
            error: error.message,
            timestamp: new Date().toISOString()
        };
    }
}

// Funcție pentru salvarea nodurilor live
async function saveLiveNodes(liveNodes) {
    try {
        const data = {
            lastUpdate: new Date().toISOString(),
            liveNodes: liveNodes,
            count: liveNodes.length
        };

        const liveNodesPath = path.join(BASE_DIR, 'src/config/live-nodes.json');

        // Asigură-te că directorul există
        const configDir = path.join(BASE_DIR, 'src/config');
        await fs.mkdir(configDir, { recursive: true });

        await fs.writeFile(liveNodesPath, JSON.stringify(data, null, 2), 'utf8');

        console.log(`Noduri live salvate: ${liveNodes.length} noduri`);
        return true;
    } catch (error) {
        console.error('Eroare la salvarea nodurilor live:', error.message);
        return false;
    }
}

// API 1: /nodes - returnează informațiile nodului curent
app.get('/nodes', async (req, res) => {
    try {
        const nodeCertificate = await loadNodeCertificate();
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

// API 2: /node-live - verifică dacă nodul este live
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

// API 3: /neighbors - returnează toți vecinii
app.get('/neighbors', async (req, res) => {
    try {
        const neighbors = await loadNeighbors();

        // Returnăm doar datele publice
        const publicNeighbors = {
            myself: { ...neighbors.myself, 'private-key': undefined },
            neighbornodes: neighbors.neighbornodes.map(node => ({
                ...node,
                'private-key': undefined
            }))
        };

        res.json({
            success: true,
            neighbors: publicNeighbors,
            totalNeighbors: neighbors.neighbornodes.length
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Eroare la încărcarea vecinilor',
            error: error.message
        });
    }
});

// API 4: /live-nodes - returnează nodurile live
app.get('/live-nodes', async (req, res) => {
    try {
        // Încercăm să citim fișierul live-nodes.json
        try {
            const liveNodesPath = path.join(BASE_DIR, 'src/config/live-nodes.json');
            const data = await fs.readFile(liveNodesPath, 'utf8');
            const liveNodesData = JSON.parse(data);

            // Verificăm dacă datele sunt recente (maxim 11 minute)
            const lastUpdate = new Date(liveNodesData.lastUpdate);
            const now = new Date();
            const minutesDiff = (now - lastUpdate) / (1000 * 60);

            if (minutesDiff > 11) {
                // Datele sunt prea vechi, facem o verificare nouă
                const freshData = await checkAllNodes();
                return res.json({
                    success: true,
                    ...freshData,
                    note: 'Date actualizate acum'
                });
            }

            return res.json({
                success: true,
                ...liveNodesData,
                note: 'Date din cache'
            });
        } catch (error) {
            // Fișierul nu există sau este corupt, facem verificare
            const freshData = await checkAllNodes();
            return res.json({
                success: true,
                ...freshData,
                note: 'Prima verificare'
            });
        }
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Eroare la obținerea nodurilor live',
            error: error.message
        });
    }
});

// API 5: /force-check - forțează verificarea nodurilor
app.get('/force-check', async (req, res) => {
    try {
        const result = await checkAllNodes();
        res.json(result);
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Eroare la forțarea verificării',
            error: error.message
        });
    }
});

// API 6: /node-certificate - returnează toate datele (cu autentificare)
app.get('/node-certificate', async (req, res) => {
    try {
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

// Ruta principală pentru test
app.get('/', (req, res) => {
    res.send('Server COMIN API is running - Use /nodes, /neighbors, /live-nodes endpoints');
});

// Ruta pentru health check
app.get('/health', async (req, res) => {
    try {
        const nodeCertificate = await loadNodeCertificate();
        const neighbors = await loadNeighbors();

        res.json({
            status: 'healthy',
            node: nodeCertificate.name,
            nodeId: nodeCertificate.id,
            neighborsCount: neighbors.neighbornodes.length,
            timestamp: new Date().toISOString(),
            version: '1.0.0'
        });
    } catch (error) {
        res.status(500).json({
            status: 'unhealthy',
            error: error.message
        });
    }
});

// Verificare periodică a nodurilor
function startPeriodicCheck() {
    // Prima verificare la 30 secunde după start
    setTimeout(async () => {
        console.log('Verificare periodică a nodurilor...');
        await checkAllNodes();

        // Apoi la fiecare 10 minute
        setInterval(async () => {
            console.log('Verificare periodică a nodurilor (10 minute)...');
            await checkAllNodes();
        }, 10 * 60 * 1000); // 10 minute
    }, 30000);
}

// Pornire server
app.listen(PORT, async () => {
    console.log(`Server COMIN API rulează pe portul ${PORT}`);
    console.log(`Director curent: ${BASE_DIR}`);

    try {
        // Încarcă certificatul
        const nodeCertificate = await loadNodeCertificate();
        console.log(`\n=== Nod încărcat ===`);
        console.log(`Nume: ${nodeCertificate.name}`);
        console.log(`ID: ${nodeCertificate.id}`);
        console.log(`Funcție: ${nodeCertificate.function}`);
        console.log(`Adresă Cosmos: ${nodeCertificate.address}`);

        // Încarcă vecinii
        const neighbors = await loadNeighbors();
        console.log(`\n=== Configurație vecini ===`);
        console.log(`Vecini configurați: ${neighbors.neighbornodes.length} noduri`);

        if (neighbors.neighbornodes.length > 0) {
            neighbors.neighbornodes.forEach((node, index) => {
                console.log(`${index + 1}. ${node.name} - ${node['api-address'] || 'Fără adresă API'}`);
            });
        } else {
            console.log('Niciun vecin configurat. Folosește fișierul exemplu ca ghid.');
        }

        // Pornim verificarea periodică
        startPeriodicCheck();

        // Verificare inițială
        console.log('\n=== Verificare inițială noduri ===');
        await checkAllNodes();

        console.log('\n=== Server pornit cu succes ===');
        console.log('API Endpoints disponibile:');
        console.log(`  http://localhost:${PORT}/`);
        console.log(`  http://localhost:${PORT}/health`);
        console.log(`  http://localhost:${PORT}/nodes`);
        console.log(`  http://localhost:${PORT}/neighbors`);
        console.log(`  http://localhost:${PORT}/live-nodes`);
        console.log(`  http://localhost:${PORT}/node-live?id=${nodeCertificate.id}`);

    } catch (error) {
        console.error('\n=== Avertisment ===');
        console.error('Eroare la inițializare:', error.message);
        console.log('\nServerul rulează cu configurație default.');
    }
});

module.exports = app; // Pentru testing