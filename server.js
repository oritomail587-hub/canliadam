const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    maxHttpBufferSize: 1e7 // Büyük fotoğrafların yüklenebilmesi için (10 MB)
});

app.use(express.json());

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

const YAYINCI_ADI = "admin";
const YAYINCI_SIFRESI = "AdminSifre";

const users = {};
const bannedUsers = new Set();
let broadcasterId = null;

app.post('/auth', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.json({ success: false, message: "İsim ve şifre gerekli!" });
    }
    if (bannedUsers.has(username)) {
        return res.json({ success: false, message: "Bu siteden banlandınız!" });
    }

    if (username === YAYINCI_ADI) {
        if (password === YAYINCI_SIFRESI) {
            return res.json({ success: true, isStreamer: true });
        } else {
            return res.json({ success: false, message: "Hatalı şifre!" });
        }
    }

    if (users[username]) {
        if (users[username] === password) {
            return res.json({ success: true, isStreamer: false });
        } else {
            return res.json({ success: false, message: "Hatalı şifre!" });
        }
    } else {
        users[username] = password;
        return res.json({ success: true, isStreamer: false });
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
            io.emit('chatMessage', {
                username: "SİSTEM",
                message: `${data.target} banlandı!`,
                isSystem: true
            });
        }
    });

    socket.on('updateStream', (state) => {
        currentStreamState = { ...currentStreamState, ...state };
        io.emit('streamState', currentStreamState);
    });

    // Yayıncı ekran paylaşımını başlattığında
    socket.on('broadcaster', () => {
        broadcasterId = socket.id;
        socket.broadcast.emit('broadcaster');
    });

    // İzleyici ekranı görmek istediğinde
    socket.on('watcher', () => {
        if (broadcasterId) {
            socket.to(broadcasterId).emit('watcher', socket.id);
        }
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

    socket.on('disconnect', () => {
        if (socket.id === broadcasterId) {
            broadcasterId = null;
        }
        if (broadcasterId) {
            socket.to(broadcasterId).emit('disconnectPeer', socket.id);
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Sunucu ${PORT} portunda çalışıyor...`));