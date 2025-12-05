const express = require('express');
const app = express();
const PORT = process.env.PORT || 3000;

// Middleware pentru a parsa JSON
app.use(express.json());

// Ruta de test
app.get('/', (req, res) => {
    res.send('Server COMIN API is running');
});

// Aici vom adăuga mai târziu /nodes și /node-live

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});