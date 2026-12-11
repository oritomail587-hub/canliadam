const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// BURAYA KENDİ KULLANICI ADINI YAZ (Sadece bu isim yayın açabilir ve banlayabilir)
const YAYINCI_ADI = "admin"; 

// Basit bellek içi veritabanı (Sunucu yeniden başlayınca sıfırlanır)
const users = {}; 
const bannedUsers = new Set();

// Kayıt ve Giriş İşlemi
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
    mode: 'image', // 'image' veya 'screen'
    imageUrl: 'https://via.placeholder.com/800x450?text=Yayin+Basliyor...'
};

io.on('connection', (socket) => {
    // Yeni bağlanana mevcut yayın durumunu gönder
    socket.emit('streamState', currentStreamState);

    // Sohbet mesajı
    socket.on('chatMessage', (data) => {
        if (bannedUsers.has(data.username)) return;
        io.emit('chatMessage', data);
    });

    // Kullanıcı Banlama (Sadece yayıncı)
    socket.on('banUser', (data) => {
        if (data.admin === YAYINCI_ADI && data.target !== YAYINCI_ADI) {
            bannedUsers.add(data.target);
            io.emit('userBanned', data.target);
            io.emit('chatMessage', { username: "SİSTEM", message: `${data.target} banlandı!`, isSystem: true });
        }
    });

    // Yayın ayarlarını güncelleme (Fotoğraf / Ekran geçişi)
    socket.on('updateStream', (state) => {
        currentStreamState = { ...currentStreamState, ...state };
        io.emit('streamState', currentStreamState);
    });

    // WebRTC Ekran Paylaşımı Sinyalleri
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