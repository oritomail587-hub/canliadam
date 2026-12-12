const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    maxHttpBufferSize: 1.5e7
});

app.use(express.json());
app.use(express.static(__dirname));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

const YAYINCI_ADI = "admin";
const YAYINCI_SIFRESI = "AdminSifre";

const users = {};
const bannedUsers = new Set();
const moderators = new Set();
let broadcasterId = null;

function getRole(username) {
    if (username === YAYINCI_ADI) return 'streamer';
    if (moderators.has(username)) return 'mod';
    return 'viewer';
}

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
            return res.json({ success: true, role: 'streamer' });
        } else {
            return res.json({ success: false, message: "Hatalı şifre!" });
        }
    }

    if (users[username]) {
        if (users[username] === password) {
            return res.json({ success: true, role: getRole(username) });
        } else {
            return res.json({ success: false, message: "Hatalı şifre!" });
        }
    } else {
        users[username] = password;
        return res.json({ success: true, role: 'viewer' });
    }
});

let currentStreamState = {
    isLive: false,
    mode: 'image',
    imageUrl: ''
};

io.on('connection', (socket) => {
    socket.emit('streamState', currentStreamState);

    socket.on('registerUser', (username) => {
        socket.data.username = username;
        if (username === YAYINCI_ADI) {
            socket.join('streamerRoom');
        }
    });

    socket.on('chatMessage', (data) => {
        if (!data || !data.username || !data.message) return;
        if (bannedUsers.has(data.username)) return;

        io.emit('chatMessage', {
            type: 'text',
            username: data.username,
            message: data.message,
            role: getRole(data.username)
        });
    });

    socket.on('chatGif', (data) => {
        if (!data || !data.username || !data.gifUrl) return;
        if (bannedUsers.has(data.username)) return;

        const cleanUrl = String(data.gifUrl).trim();
        const isSafeUrl =
            cleanUrl.startsWith('https://') ||
            cleanUrl.startsWith('http://') ||
            cleanUrl.startsWith('data:image/gif;base64,');
        if (!isSafeUrl) return;

        io.emit('chatMessage', {
            type: 'gif',
            username: data.username,
            gifUrl: cleanUrl,
            role: getRole(data.username)
        });
    });

    socket.on('toggleMod', (data) => {
        if (socket.data.username !== YAYINCI_ADI) return;
        const target = data.target;
        if (!target || target === YAYINCI_ADI) return;

        let isModNow = false;
        if (moderators.has(target)) {
            moderators.delete(target);
            isModNow = false;
        } else {
            moderators.add(target);
            isModNow = true;
        }

        io.emit('modStatusUpdated', { target, isMod: isModNow });
        io.emit('chatMessage', {
            type: 'text',
            username: "SİSTEM",
            message: isModNow ? `${target} moderatör yapıldı.` : `${target} moderatörlükten alındı.`,
            isSystem: true
        });
    });

    socket.on('banUser', (data) => {
        const actor = socket.data.username;
        const target = data.target;
        if (!actor || !target || target === YAYINCI_ADI) return;

        const actorIsStreamer = actor === YAYINCI_ADI;
        const actorIsMod = moderators.has(actor);
        const targetIsMod = moderators.has(target);

        if (actorIsStreamer || (actorIsMod && !targetIsMod)) {
            bannedUsers.add(target);
            io.emit('userBanned', target);
            io.emit('chatMessage', {
                type: 'text',
                username: "SİSTEM",
                message: `${target} banlandı.`,
                isSystem: true
            });
        }
    });

    socket.on('sendRequest', (data) => {
        const sender = socket.data.username;
        const text = (data.requestText || "").trim();
        if (!sender || !text) return;
        if (bannedUsers.has(sender)) return;
        if (getRole(sender) !== 'viewer') return;

        io.to('streamerRoom').emit('incomingRequest', {
            username: sender,
            requestText: text,
            time: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
        });
    });

    socket.on('updateStream', (state) => {
        if (socket.data.username !== YAYINCI_ADI) return;
        currentStreamState = { ...currentStreamState, ...state };
        io.emit('streamState', currentStreamState);
    });

    socket.on('broadcaster', () => {
        if (socket.data.username !== YAYINCI_ADI) return;
        broadcasterId = socket.id;
        socket.broadcast.emit('broadcaster');
    });

    socket.on('watcher', () => {
        if (broadcasterId) {
            socket.to(broadcasterId).emit('watcher', socket.id);
        }
    });

    // Moderatör mikrofon sinyalleri
    socket.on('modMicStatus', (isOpen) => {
        const uname = socket.data.username;
        if (!uname || !moderators.has(uname)) return;
        socket.broadcast.emit('modMicStatus', { username: uname, socketId: socket.id, isOpen: !!isOpen });
    });

    socket.on('modMicRequest', (modSocketId) => {
        socket.to(modSocketId).emit('modMicRequest', socket.id);
    });

    socket.on('modMicOffer', (targetId, sdp) => {
        socket.to(targetId).emit('modMicOffer', socket.id, sdp);
    });

    socket.on('modMicAnswer', (targetId, sdp) => {
        socket.to(targetId).emit('modMicAnswer', socket.id, sdp);
    });

    socket.on('modMicCandidate', (targetId, candidate) => {
        socket.to(targetId).emit('modMicCandidate', socket.id, candidate);
    });

    socket.on('offer', (id, message) => {
        if (socket.data.username !== YAYINCI_ADI) return;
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
        io.emit('modMicStatus', { username: socket.data.username, socketId: socket.id, isOpen: false });
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Sunucu ${PORT} portunda çalışıyor...`));