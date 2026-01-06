const express = require('express');
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const axios = require('axios');
const https = require('https');
const http = require('http');
const app = express();
const HTTPS_PORT = process.env.HTTPS_PORT || 3443;
const HTTP_PORT = process.env.HTTP_PORT || 3080;

app.use(express.json());

// Base directory
const BASE_DIR = __dirname;

// Path-uri pentru certificate
const SSL_CERT_PATH = path.join(BASE_DIR, 'src/config/ssl/server.crt');
const SSL_KEY_PATH = path.join(BASE_DIR, 'src/config/ssl/server.key');
const SSL_CA_PATH = path.join(BASE_DIR, 'src/config/ssl/ca.crt');

// Verifică existența certificatelor SSL
function checkSSLCertificates() {
    const certsExist = {
        cert: fsSync.existsSync(SSL_CERT_PATH),
        key: fsSync.existsSync(SSL_KEY_PATH),
        ca: fsSync.existsSync(SSL_CA_PATH)
    };

    console.log('\n=== Verificare certificate SSL/TLS ===');
    console.log(`✓ Certificat server: ${certsExist.cert ? 'GĂSIT' : 'LIPSEȘTE'} (${SSL_CERT_PATH})`);
    console.log(`✓ Cheie privată: ${certsExist.key ? 'GĂSIT' : 'LIPSEȘTE'} (${SSL_KEY_PATH})`);
    console.log(`✓ Certificat CA: ${certsExist.ca ? 'GĂSIT' : 'LIPSEȘTE'} (${SSL_CA_PATH})`);

    if (!certsExist.cert || !certsExist.key) {
        console.warn('\n⚠️  ATENȚIE: Certificate SSL/TLS lipsesc!');
        console.warn('   Serverul va rula DOAR pe HTTP (nesigur).');
        console.warn('   Pentru HTTPS, generează certificate cu:');
        console.warn('   node src/scripts/generate-ssl-certificates.js');
        return false;
    }

    console.log('✓ Toate certificatele SSL/TLS sunt prezente.');
    return true;
}

// Funcție pentru încărcarea certificatelor SSL
function loadSSLCertificates() {
    try {
        const options = {
            cert: fsSync.readFileSync(SSL_CERT_PATH),
            key: fsSync.readFileSync(SSL_KEY_PATH)
        };

        // Adaugă CA dacă există
        if (fsSync.existsSync(SSL_CA_PATH)) {
            options.ca = fsSync.readFileSync(SSL_CA_PATH);
        }

        // Opțiuni suplimentare pentru securitate
        options.minVersion = 'TLSv1.2';
        options.ciphers = [
            'ECDHE-RSA-AES128-GCM-SHA256',
            'ECDHE-RSA-AES256-GCM-SHA384',
            'DHE-RSA-AES128-GCM-SHA256'
        ].join(':');
        options.honorCipherOrder = true;

        console.log('✓ Certificate SSL/TLS încărcate cu succes.');
        return options;
    } catch (error) {
        console.error(`❌ Eroare la încărcarea certificatelor SSL: ${error.message}`);
        return null;
    }
}

// [Toate funcțiile existente rămân aceleași: loadNodeCertificate, loadNeighbors, etc.]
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

// Funcție pentru verificarea unui nod - MODIFICAT pentru HTTPS
async function checkNodeLive(node) {
    const startTime = Date.now();
    try {
        const apiAddress = node['api-address'] || node.apiAddress;
        if (!apiAddress) {
            console.warn(`Nodul ${node.name} nu are adresă API`);
            return { ...node, live: false, lastChecked: new Date().toISOString() };
        }

        // Determinați protocolul bazat pe adresă
        let url = apiAddress;
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
            // Încercăm HTTPS prima dată, apoi HTTP ca fallback
            url = `https://${apiAddress}`;
        }

        // Adăugăm endpoint-ul pentru verificare
        if (!url.endsWith('/')) url += '/';
        const checkUrl = url + 'node-live?id=' + node.id;

        // Configură axios pentru a accepta self-signed certificates
        const axiosConfig = {
            timeout: 5000,
            httpsAgent: new https.Agent({
                rejectUnauthorized: false // Acceptă self-signed certificates pentru testare
            })
        };

        const response = await axios.get(checkUrl, axiosConfig);

        if (response.data.success && response.data.live) {
            return {
                ...node,
                live: true,
                lastChecked: new Date().toISOString(),
                responseTime: Date.now() - startTime,
                protocol: url.startsWith('https') ? 'HTTPS' : 'HTTP'
            };
        } else {
            return {
                ...node,
                live: false,
                lastChecked: new Date().toISOString(),
                error: 'Nodul a răspuns dar nu este live',
                protocol: url.startsWith('https') ? 'HTTPS' : 'HTTP'
            };
        }
    } catch (error) {
        // Încercăm HTTP dacă HTTPS a eșuat
        try {
            const apiAddress = node['api-address'] || node.apiAddress;
            if (apiAddress) {
                let httpUrl = apiAddress;
                if (!httpUrl.startsWith('http://') && !httpUrl.startsWith('https://')) {
                    httpUrl = `http://${apiAddress}`;
                }

                if (!httpUrl.endsWith('/')) httpUrl += '/';
                const httpCheckUrl = httpUrl + 'node-live?id=' + node.id;

                const httpResponse = await axios.get(httpCheckUrl, { timeout: 3000 });

                if (httpResponse.data.success && httpResponse.data.live) {
                    return {
                        ...node,
                        live: true,
                        lastChecked: new Date().toISOString(),
                        responseTime: Date.now() - startTime,
                        protocol: 'HTTP',
                        warning: 'Folosește HTTP (nesigur)'
                    };
                }
            }
        } catch (httpError) {
            // Ignoră eroarea HTTP, returnăm eroarea originală HTTPS
        }

        return {
            ...node,
            live: false,
            lastChecked: new Date().toISOString(),
            error: error.message || 'Eroare de conexiune',
            protocol: 'HTTP/HTTPS'
        };
    }
}

// [Restul funcțiilor rămân identice: saveLiveNodes, API endpoints, etc.]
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
            address: nodeCertificate.address,
            protocol: req.secure ? 'HTTPS' : 'HTTP'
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

// API nou: /ssl-info - returnează informații despre SSL/TLS
app.get('/ssl-info', (req, res) => {
    const sslInfo = {
        secure: req.secure,
        protocol: req.protocol,
        hostname: req.hostname,
        certificates: checkSSLCertificates(),
        recommendedPorts: {
            http: HTTP_PORT,
            https: HTTPS_PORT
        }
    };

    res.json({
        success: true,
        ssl: sslInfo
    });
});

// Ruta principală pentru test
app.get('/', (req, res) => {
    const protocol = req.secure ? 'HTTPS' : 'HTTP';
    res.send(`Server COMIN API is running on ${protocol} - Use /nodes, /neighbors, /live-nodes endpoints`);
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
            protocol: req.secure ? 'HTTPS' : 'HTTP',
            timestamp: new Date().toISOString(),
            version: '1.1.0'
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

// Pornire server cu suport HTTPS și HTTP
async function startServer() {
    const hasSSL = checkSSLCertificates();
    let httpsServer = null;
    let httpServer = null;

    // Pornește server HTTPS dacă certificatele există
    if (hasSSL) {
        const sslOptions = loadSSLCertificates();
        if (sslOptions) {
            httpsServer = https.createServer(sslOptions, app);
            httpsServer.listen(HTTPS_PORT, () => {
                console.log(`\n✅ Server HTTPS COMIN API rulează pe portul ${HTTPS_PORT}`);
                console.log(`   🔐 Accesează: https://localhost:${HTTPS_PORT}`);
                console.log(`   📄 Certificat: ${SSL_CERT_PATH}`);
            });

            // Gestionare erori HTTPS
            httpsServer.on('error', (error) => {
                console.error(`❌ Eroare server HTTPS: ${error.message}`);
            });
        }
    }

    // Pornește server HTTP întotdeauna (pentru compatibilitate)
    httpServer = http.createServer(app);
    httpServer.listen(HTTP_PORT, async () => {
        console.log(`\n✅ Server HTTP COMIN API rulează pe portul ${HTTP_PORT}`);
        console.log(`   🔓 Accesează: http://localhost:${HTTP_PORT}`);

        if (!hasSSL) {
            console.log(`\n⚠️  MODUL NESIGUR: Serverul rulează DOAR pe HTTP.`);
            console.log(`   Pentru HTTPS, generează certificate SSL/TLS.`);
        }
    });

    // Afișează informații de conectare
    console.log('\n' + '='.repeat(60));
    console.log('SERVER COMIN API - CONEXIUNI DISPONIBILE:');
    console.log('='.repeat(60));

    if (httpsServer) {
        console.log(`🔐 HTTPS (SECURIZAT):`);
        console.log(`   • https://localhost:${HTTPS_PORT}`);
        console.log(`   • https://[IP_ADRESA]:${HTTPS_PORT}`);
        console.log(`   • Port: ${HTTPS_PORT} (recomandat pentru producție)`);
    }

    console.log(`\n🔓 HTTP (DEZVOLTARE):`);
    console.log(`   • http://localhost:${HTTP_PORT}`);
    console.log(`   • http://[IP_ADRESA]:${HTTP_PORT}`);
    console.log(`   • Port: ${HTTP_PORT} (doar pentru test)`);

    console.log('\n📡 ENDPOINTS DISPONIBILE:');
    console.log(`   • /              - Pagina principală`);
    console.log(`   • /health        - Verificare status`);
    console.log(`   • /ssl-info      - Informații SSL/TLS`);
    console.log(`   • /nodes         - Informații nod curent`);
    console.log(`   • /neighbors     - Listă vecini`);
    console.log(`   • /live-nodes    - Noduri active`);
    console.log(`   • /node-live?id= - Verificare nod specific`);
    console.log('='.repeat(60));

    try {
        // Încarcă certificatul nodului
        const nodeCertificate = await loadNodeCertificate();
        console.log(`\n=== NOD ÎNCĂRCAT ===`);
        console.log(`📛 Nume: ${nodeCertificate.name}`);
        console.log(`🔑 ID: ${nodeCertificate.id}`);
        console.log(`⚙️  Funcție: ${nodeCertificate.function}`);
        console.log(`📍 Adresă Cosmos: ${nodeCertificate.address}`);

        // Încarcă vecinii
        const neighbors = await loadNeighbors();
        console.log(`\n=== CONFIGURAȚIE VECINI ===`);
        console.log(`🤝 Vecini configurați: ${neighbors.neighbornodes.length} noduri`);

        if (neighbors.neighbornodes.length > 0) {
            neighbors.neighbornodes.forEach((node, index) => {
                const apiAddr = node['api-address'] || node.apiAddress || 'Fără adresă API';
                console.log(`${index + 1}. ${node.name} - ${apiAddr}`);
            });
        } else {
            console.log('ℹ️  Niciun vecin configurat. Folosește neighbors.example.json ca ghid.');
        }

        // Pornim verificarea periodică
        startPeriodicCheck();

        // Verificare inițială
        console.log('\n=== VERIFICARE INIȚIALĂ NODURI ===');
        await checkAllNodes();

    } catch (error) {
        console.error('\n⚠️  ATENȚIE LA INIȚIALIZARE:');
        console.error(`   ${error.message}`);
        console.log('\nℹ️  Serverul rulează cu configurație basic.');
    }

    return { httpsServer, httpServer };
}

// Pornire server
if (require.main === module) {
    startServer().catch(error => {
        console.error('❌ Eroare critică la pornirea serverului:', error);
        process.exit(1);
    });
}

module.exports = { app, startServer, checkSSLCertificates, loadSSLCertificates }; // Pentru testing