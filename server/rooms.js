const crypto = require("crypto");

const rooms = new Map();
const MIN_BOT_WPM = 10;
const MAX_BOT_WPM = 200;
const MAX_PLAYERS = 6;
const VALID_CARS = ["supra", "brz", "gr-corolla", "gtr"];

// Creates a six-character uppercase code for a private room.
function generateRoomCode() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

// Removes internal player state before sharing room players with clients.
function getPublicPlayers(room) {
  return room.players.map((player) => ({
    id: player.id,
    name: player.name,
    car: player.car,
    progress: player.progress,
    finished: player.finished,
    wpm: player.wpm,
    accuracy: player.accuracy,
    finishPlace: player.finishPlace ?? null,
    isBot: player.isBot || false,
    botWpm: player.botWpm,
  }));
}

// Cancels any scheduled bot typing when a race or room ends.
function stopBotTyping(room) {
  room.players.forEach((player) => {
    if (player.botTimer) {
      clearTimeout(player.botTimer);
      delete player.botTimer;
    }
  });
}

// Removes a player, reassigns the host if needed, and deletes empty rooms.
function removePlayerFromRoom(io, roomCode, playerId) {
  const room = rooms.get(roomCode);
  if (!room) return;

  room.players = room.players.filter((player) => player.id !== playerId);

  const humanPlayers = room.players.filter((player) => !player.isBot);
  if (humanPlayers.length === 0) {
    stopBotTyping(room);
    rooms.delete(roomCode);
    return;
  }

  if (room.host === playerId) {
    room.host = humanPlayers[0].id;
  }

  io.to(roomCode).emit("room-updated", room);
}

// Registers socket events for room membership, bots, cars, and departures.
function registerRoomHandlers(io, socket) {
  // Adds a bot to the host's waiting room when there is space.
  socket.on("add-bot", (callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.host !== socket.id) {
      return callback?.({
        success: false,
        message: "Only the host can add bots",
      });
    }

    if (room.status !== "waiting") {
      return callback?.({
        success: false,
        message: "Bots can only be added while waiting",
      });
    }

    if (room.players.length >= MAX_PLAYERS) {
      return callback?.({
        success: false,
        message: "Room is full",
      });
    }

    let botNumber = 1;
    while (room.players.some((player) => player.name === `Bot ${botNumber}`)) {
      botNumber++;
    }

    const bot = {
      id: `bot-${crypto.randomUUID()}`,
      name: `Bot ${botNumber}`,
      car: VALID_CARS[(botNumber - 1) % VALID_CARS.length],
      progress: 0,
      typed: "",
      finished: false,
      wpm: 0,
      botWpm: 40,
      accuracy: 100,
      correctCharacters: 0,
      incorrectCharacters: 0,
      finishPlace: null,
      rematch: false,
      isBot: true,
    };

    room.players.push(bot);
    io.to(roomCode).emit("room-updated", room);
    callback?.({ success: true, room });
  });

  // Removes a selected bot from the host's waiting room.
  socket.on("remove-bot", ({ botId }, callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.host !== socket.id) {
      return callback?.({
        success: false,
        message: "Only the host can remove bots",
      });
    }

    if (room.status !== "waiting") {
      return callback?.({
        success: false,
        message: "Bots can only be removed while waiting",
      });
    }

    const botIndex = room.players.findIndex(
      (player) => player.id === botId && player.isBot
    );
    if (botIndex === -1) {
      return callback?.({
        success: false,
        message: "Bot not found",
      });
    }

    room.players.splice(botIndex, 1);
    io.to(roomCode).emit("room-updated", room);
    callback?.({ success: true, room });
  });

  // Validates and applies a new typing speed for a bot.
  socket.on("set-bot-wpm", ({ botId, wpm }, callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);
    const bot = room?.players.find(
      (player) => player.id === botId && player.isBot
    );

    if (!room || room.host !== socket.id) {
      return callback?.({
        success: false,
        message: "Only the host can change bot speed",
      });
    }

    if (room.status !== "waiting") {
      return callback?.({
        success: false,
        message: "Bot speed can only be changed while waiting",
      });
    }

    const speed = Number(wpm);
    if (
      !bot ||
      !Number.isInteger(speed) ||
      speed < MIN_BOT_WPM ||
      speed > MAX_BOT_WPM
    ) {
      return callback?.({
        success: false,
        message: `Bot speed must be between ${MIN_BOT_WPM} and ${MAX_BOT_WPM} WPM`,
      });
    }

    bot.botWpm = speed;
    io.to(roomCode).emit("room-updated", room);
    callback?.({ success: true });
  });

  // Changes the connected player's car before the race starts.
  socket.on("change-car", (carId, callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room) {
      return callback?.({
        success: false,
        message: "Room not found",
      });
    }

    if (room.status !== "waiting") {
      return callback?.({
        success: false,
        message: "Race already started",
      });
    }

    const player = room.players.find((candidate) => candidate.id === socket.id);
    if (!player) {
      return callback?.({
        success: false,
        message: "Player not found",
      });
    }

    if (!VALID_CARS.includes(carId)) {
      return callback?.({
        success: false,
        message: "Invalid car",
      });
    }

    player.car = carId;
    io.to(roomCode).emit("room-updated", room);
    callback?.({
      success: true,
      car: player.car,
    });
  });

  // Creates a room and registers its creator as the host.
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
          accuracy: 100,
          correctCharacters: 0,
          incorrectCharacters: 0,
          car: "supra",
          finishPlace: null,
          rematch: false,
        },
      ],
    };

    rooms.set(roomCode, room);
    socket.join(roomCode);
    socket.data.roomCode = roomCode;
    callback({ success: true, room });
  });

  // Adds the connected player to an existing room if it is still joinable.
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

    if (room.players.length >= MAX_PLAYERS) {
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
      accuracy: 100,
      correctCharacters: 0,
      incorrectCharacters: 0,
      finishPlace: null,
      rematch: false,
    };

    room.players.push(player);
    socket.join(roomCode);
    socket.data.roomCode = roomCode;

    io.to(roomCode).emit("room-updated", room);
    callback({ success: true, room });
  });

  // Cleans up room membership when the connection closes or the player leaves.
  socket.on("disconnect", () => {
    const roomCode = socket.data.roomCode;
    if (!rooms.has(roomCode)) return;

    removePlayerFromRoom(io, roomCode, socket.id);
    console.log("Player disconnected:", socket.id);
  });

  socket.on("leave-room", (callback) => {
    const roomCode = socket.data.roomCode;

    if (roomCode && rooms.has(roomCode)) {
      removePlayerFromRoom(io, roomCode, socket.id);
      socket.leave(roomCode);
    }

    delete socket.data.roomCode;
    callback?.({ success: true });
  });
}

module.exports = {
  getPublicPlayers,
  registerRoomHandlers,
  rooms,
  stopBotTyping,
};
