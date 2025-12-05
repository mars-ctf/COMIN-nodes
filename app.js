const express = require('express');
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Ruta principală pentru test
app.get('/', (req, res) => {
    res.send('Server COMIN API is running');
});

// Listă hardcodată de noduri COMIN (simulare)
const cominNodes = [
    { id: 1, name: 'COMIN-Server-01', ip: '192.168.1.10', status: 'live' },
    { id: 2, name: 'COMIN-Server-02', ip: '192.168.1.11', status: 'live' },
    { id: 3, name: 'COMIN-Server-03', ip: '192.168.1.12', status: 'down' },
    { id: 4, name: 'COMIN-Server-04', ip: '192.168.1.13', status: 'live' },
    { id: 5, name: 'COMIN-Server-05', ip: '192.168.1.14', status: 'down' }
];

// API 1: /nodes - returnează lista nodurilor live
app.get('/nodes', (req, res) => {
    const liveNodes = cominNodes.filter(node => node.status === 'live');
    res.json({
        success: true,
        count: liveNodes.length,
        nodes: liveNodes
    });
});

// API 2: /node-live - verifică dacă un nod este live
app.get('/node-live', (req, res) => {
    const nodeId = parseInt(req.query.id);

    if (!nodeId || isNaN(nodeId)) {
        return res.status(400).json({
            success: false,
            message: 'ID nod lipsă sau invalid. Folosește ?id=număr'
        });
    }

    const node = cominNodes.find(n => n.id === nodeId);

    if (!node) {
        return res.status(404).json({
            success: false,
            message: `Nodul cu ID ${nodeId} nu a fost găsit`
        });
    }

    const isLive = node.status === 'live';

    res.json({
        success: true,
        nodeId: nodeId,
        nodeName: node.name,
        live: isLive
    });
});

// Pornire server
app.listen(PORT, () => {
    console.log(`Server COMIN API is running on port ${PORT}`);
});