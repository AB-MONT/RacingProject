
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);

app.use(cors());

const io = new Server(server, {
  cors: {
    origin: "http://localhost:5173",
    methods: ["GET", "POST"],
  },
});

const rooms = new Map();

const racePassage =
  "The fastest way to become better at something is to practice every single day and never give up.";

function generateRoomCode() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

io.on("connection", (socket) => {
  console.log("Player connected:", socket.id);

  socket.on("change-car", (carId, callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    // Check if room exists
    if (!room) {
      return callback?.({
        success: false,
        message: "Room not found",
      });
    }

    // Only allow car changes while waiting
    if (room.status !== "waiting") {
      return callback?.({
        success: false,
        message: "Race already started",
      });
    }

    // Find player
    const player = room.players.find(
      (p) => p.id === socket.id
    );

    if (!player) {
      return callback?.({
        success: false,
        message: "Player not found",
      });
    }

    // Available cars
    const validCars = [
      "supra",
      "brz",
      "gr-corolla", 
      "gtr"
    ];

    // Validate car
    if (!validCars.includes(carId)) {
      return callback?.({
        success: false,
        message: "Invalid car",
      });
    }

    // Update player's car
    player.car = carId;

    // Notify everyone in the room
    io.to(roomCode).emit("room-updated", room);

    // Confirm success
    callback?.({
      success: true,
      car: player.car,
    });
  });

  socket.on("create-room", ({ name }, callback) => {
    const roomCode = generateRoomCode();

    const room = {
      code: roomCode,
      host: socket.id,
      status: "waiting",
      players: [
        {
          id: socket.id,
          name: String(name || "Player").slice(0, 20),
          progress: 0,
          typed: "",
          finished: false,
          wpm: 0,
          car: "supra",
          finishTime: null,
          rematch: false,
        },
      ],
    };

    rooms.set(roomCode, room);
    socket.join(roomCode);
    socket.data.roomCode = roomCode;

    callback({ success: true, room });
  });

  socket.on("join-room", ({ code, name }, callback) => {
    const roomCode = String(code || "").toUpperCase();
    const room = rooms.get(roomCode);

    if (!room) {
      return callback({
        success: false,
        message: "Room not found",
      });
    }

    if (room.status !== "waiting") {
      return callback({
        success: false,
        message: "Race already started",
      });
    }

    if (room.players.length >= 6) {
      return callback({
        success: false,
        message: "Room is full",
      });
    }

    const player = {
          id: socket.id,
          name: String(name || "Player").slice(0, 20),
          progress: 0,
          typed: "",
          finished: false,
          car: "supra",
          wpm: 0,
          finishTime: null,
          rematch: false,
        };

    room.players.push(player);
    socket.join(roomCode);
    socket.data.roomCode = roomCode;

    io.to(roomCode).emit("room-updated", room);

    callback({ success: true, room });
  });

  socket.on("start-race", (callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.host !== socket.id) {
      return callback?.({
        success: false,
        message: "Only the host can start the race",
      });
    }

    if (room.status !== "waiting" || room.players.length < 2) {
      return callback?.({
        success: false,
        message: "At least two players are needed",
      });
    }

    room.status = "countdown";

    let count = 3;

    io.to(roomCode).emit("race-countdown", {
      seconds: count,
    });

    const countdownInterval = setInterval(() => {
      count--;

      if (count > 0) {
        io.to(roomCode).emit("race-countdown", {
          seconds: count,
        });
      } else {
        clearInterval(countdownInterval);

        if (rooms.get(roomCode) !== room) return;

        room.status = "racing";
        room.raceStartedAt = Date.now();

        io.to(roomCode).emit("race-started", {
          status: "racing",
          players: room.players.map((p) => ({
            id: p.id,
            name: p.name,
            car: p.car,
            progress: p.progress,
            finished: p.finished,
            wpm: p.wpm,
          })),
        });
      }
    }, 1000);

    callback?.({ success: true });
  });

  socket.on("type-character", ({ character }) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.status !== "racing") return;

    const player = room.players.find(
      (p) => p.id === socket.id
    );

    if (!player || player.finished) return;

    const nextIndex = player.typed.length;
    const expected = racePassage[nextIndex];

    // Reject incorrect characters
    if (character !== expected) {
      socket.emit("typing-result", {
        accepted: false,
        typed: player.typed,
      });
      return;
    }

    player.typed += character;

    player.progress =
      (player.typed.length / racePassage.length) * 100;

    // Calculate words per minute
    if (room.raceStartedAt) {
      const elapsedMinutes =
        (Date.now() - room.raceStartedAt) / 60000;

      player.wpm =
        elapsedMinutes > 0
          ? Math.round((player.typed.length / 5) / elapsedMinutes)
          : 0;
    }

    if (player.typed.length === racePassage.length) {
      player.finished = true;
      player.finishTime = Date.now();
    }

    io.to(roomCode).emit("race-progress", {
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        car: p.car,
        progress: p.progress,
        finished: p.finished,
        wpm: p.wpm,
      })),
    });

    socket.emit("typing-result", {
      accepted: true,
      typed: player.typed,
    });

    if (player.finished) {
      const finishedPlayers = room.players.filter(
        (p) => p.finished
      );

      if (finishedPlayers.length === 1) {
        io.to(roomCode).emit("race-finished", {
          winner: player.name,
        });
      }

      if (finishedPlayers.length === room.players.length) {
        room.status = "finished";

        io.to(roomCode).emit("race-results-updated", {
          players: room.players,
        });
      }
    }
  });

  socket.on("disconnect", () => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room) return;

    room.players = room.players.filter(
      (player) => player.id !== socket.id
    );

    if (room.players.length === 0) {
      rooms.delete(roomCode);
    } else {
      if (room.host === socket.id) {
        room.host = room.players[0].id;
      }

      io.to(roomCode).emit("room-updated", room);
    }

    console.log("Player disconnected:", socket.id);
  });

  socket.on("leave-room", (callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (roomCode && room) {
      room.players = room.players.filter(
        (player) => player.id !== socket.id
      );

      if (room.players.length === 0) {
        rooms.delete(roomCode);
      } else {
        if (room.host === socket.id) {
          room.host = room.players[0].id;
        }

        io.to(roomCode).emit("room-updated", room);
      }

      socket.leave(roomCode);
    }

    delete socket.data.roomCode;

    if (typeof callback === "function") {
      callback({ success: true });
    }
  });

  socket.on("request-rematch", (callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.status !== "finished") {
      return callback?.({
        success: false,
        message: "Race is not finished",
      });
    }

    const player = room.players.find(
      (p) => p.id === socket.id
    );

    if (!player) {
      return callback?.({
        success: false,
        message: "Player not found",
      });
    }

    player.rematch = true;

    io.to(roomCode).emit("rematch-updated", {
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        rematch: p.rematch,
      })),
    });

    callback?.({ success: true });

    // Wait until every player votes for a rematch.
    if (room.players.every((p) => p.rematch)) {
      room.players.forEach((p) => {
        p.progress = 0;
        p.typed = "";
        p.finished = false;
        p.wpm = 0;
        p.finishTime = null;
        p.rematch = false;
      });

      room.status = "countdown";

      io.to(roomCode).emit("rematch-starting", {
        players: room.players,
      });

      let count = 3;

      io.to(roomCode).emit("race-countdown", {
        seconds: count,
      });

      const interval = setInterval(() => {
        count--;

        if (count > 0) {
          io.to(roomCode).emit("race-countdown", {
            seconds: count,
          });
        } else {
          clearInterval(interval);

          if (rooms.get(roomCode) !== room) return;

          room.status = "racing";

          io.to(roomCode).emit("race-started", {
            status: "racing",
          });
        }
      }, 1000);
    }
  });

});

app.get("/", (req, res) => {
  res.send("MontanaDrift multiplayer server is running!");
});

server.listen(3001, () => {
  console.log("MontanaDrift server running on port 3001");
});
