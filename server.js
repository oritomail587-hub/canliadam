const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());

// Ana sayfa isteğinde aynı klasördeki index.html dosyasını gönder
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// BURAYA KENDİ KULLANICI ADINI YAZ
const YAYINCI_ADI = "admin";

const users = {};
const bannedUsers = new Set();

app.post('/auth', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.json({ success: false, message: "İsim ve şifre gerekli!" });
    if (bannedUsers.has(username)) return res.json({ success: false, message: "Bu siteden banlandınız!" });

    if (users[username]) {
        if (users[username] === password) {
            return res.json({ success: true, isStreamer: username === YAYINCI_ADI });
        } else {
            return res.json({ success: false, message: "Hatalı şifre!" });
        }
    } else {
        users[username] = password;
        return res.json({ success: true, isStreamer: username === YAYINCI_ADI });
    }
});

let currentStreamState = {
    isLive: false,
    mode: 'image',
    imageUrl: 'https://via.placeholder.com/800x450?text=Yayin+Basliyor...'
};

io.on('connection', (socket) => {
    socket.emit('streamState', currentStreamState);

    socket.on('chatMessage', (data) => {
        if (bannedUsers.has(data.username)) return;
        io.emit('chatMessage', data);
    });

    socket.on('banUser', (data) => {
        if (data.admin === YAYINCI_ADI && data.target !== YAYINCI_ADI) {
            bannedUsers.add(data.target);
            io.emit('userBanned', data.target);
            io.emit('chatMessage', { username: "SİSTEM", message: `${data.target} banlandı!`, isSystem: true });
        }
    });

    socket.on('updateStream', (state) => {
        currentStreamState = { ...currentStreamState, ...state };
        io.emit('streamState', currentStreamState);
    });

    socket.on('watcher', () => {
        socket.broadcast.emit('watcher', socket.id);
    });
    socket.on('offer', (id, message) => {
        socket.to(id).emit('offer', socket.id, message);
    });
    socket.on('answer', (id, message) => {
        socket.to(id).emit('answer', socket.id, message);
    });
    socket.on('candidate', (id, message) => {
        socket.to(id).emit('candidate', socket.id, message);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Sunucu ${PORT} portunda çalışıyor...`));