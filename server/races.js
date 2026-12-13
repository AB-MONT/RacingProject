const {
  getPublicPlayers,
  rooms,
  stopBotTyping,
} = require("./rooms");
const { fetchRacePassage } = require("./passages");

// Broadcasts the current public progress for all players in a room.
function publishRaceProgress(io, roomCode, room) {
  io.to(roomCode).emit("race-progress", {
    players: getPublicPlayers(room),
  });
}

// Marks a player finished, assigns their place, and publishes race completion events.
function finishPlayer(io, roomCode, room, player) {
  player.finished = true;

  const finishedPlayers = room.players.filter((candidate) => candidate.finished);
  player.finishPlace = finishedPlayers.length;

  if (finishedPlayers.length === 1) {
    io.to(roomCode).emit("race-finished", {
      winner: player.name,
    });
  }

  if (finishedPlayers.length === room.players.length) {
    room.status = "finished";
    stopBotTyping(room);
    io.to(roomCode).emit("race-results-updated", {
      players: room.players,
    });
  }
}

// Starts simulated typing for every bot once a human begins typing.
function startBotTyping(io, roomCode, room) {
  if (room.botsStarted) return;
  room.botsStarted = true;

  room.players
    .filter((player) => player.isBot)
    .forEach((bot) => {
      function typeNextCharacter() {
        if (
          rooms.get(roomCode) !== room ||
          room.status !== "racing" ||
          bot.finished
        ) {
          return;
        }

        const character = room.passage[bot.typed.length];
        if (character === undefined) return;

        bot.typed += character;
        bot.progress = (bot.typed.length / room.passage.length) * 100;
        bot.wpm = bot.botWpm;
        bot.accuracy = 100;

        if (bot.typed.length === room.passage.length) {
          finishPlayer(io, roomCode, room, bot);
        }

        publishRaceProgress(io, roomCode, room);

        if (!bot.finished && room.status === "racing") {
          bot.botTimer = setTimeout(typeNextCharacter, 12000 / bot.botWpm);
        }
      }

      bot.botTimer = setTimeout(typeNextCharacter, 0);
    });
}

// Counts down to the start and then changes the room to racing.
function beginRaceCountdown(io, roomCode, room) {
  room.status = "countdown";
  room.botsStarted = false;

  let count = 3;
  const emitCountdown = () => {
    io.to(roomCode).emit("race-countdown", {
      seconds: count,
      passage: room.passage,
    });
  };

  emitCountdown();

  const countdownInterval = setInterval(() => {
    count--;

    if (count > 0) {
      emitCountdown();
      return;
    }

    clearInterval(countdownInterval);
    if (rooms.get(roomCode) !== room) return;

    room.status = "racing";
    room.raceStartedAt = Date.now();

    io.to(roomCode).emit("race-started", {
      status: "racing",
      passage: room.passage,
      players: getPublicPlayers(room),
    });
  }, 1000);
}

// Registers socket events that control races, typing, results, and rematches.
function registerRaceHandlers(io, socket) {
  // Loads a passage, verifies the room is still eligible, then starts the countdown.
  socket.on("start-race", async (callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.host !== socket.id) {
      return callback?.({
        success: false,
        message: "Only the host can start the race",
      });
    }

    if (room.status !== "waiting" || room.players.length < 1) {
      return callback?.({
        success: false,
        message: "At least one player is needed",
      });
    }

    room.status = "preparing";
    io.to(roomCode).emit("room-updated", room);

    try {
      room.passage = await fetchRacePassage();
    } catch (error) {
      console.error("Failed to fetch race quote:", error);

      if (rooms.get(roomCode) === room) {
        room.status = "waiting";
        io.to(roomCode).emit("room-updated", room);
      }

      callback?.({
        success: false,
        message: "Could not load a race passage. Please try again.",
      });
      return;
    }

    if (
      rooms.get(roomCode) !== room ||
      room.host !== socket.id ||
      room.status !== "preparing" ||
      room.players.length < 1
    ) {
      if (rooms.get(roomCode) === room && room.status === "preparing") {
        room.status = "waiting";
        io.to(roomCode).emit("room-updated", room);
      }

      callback?.({
        success: false,
        message: "The race could not start. Please try again.",
      });
      return;
    }

    beginRaceCountdown(io, roomCode, room);
    callback?.({ success: true });
  });

  // Checks each typed character against the passage and updates player statistics.
  socket.on("type-character", ({ character }) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.status !== "racing") return;

    const player = room.players.find((candidate) => candidate.id === socket.id);
    if (!player || player.finished) return;

    if (!player.isBot) {
      startBotTyping(io, roomCode, room);
    }

    const expected = room.passage[player.typed.length];
    if (character !== expected) {
      player.incorrectCharacters = (player.incorrectCharacters || 0) + 1;
      player.accuracy = player.correctCharacters
        ? Math.round(
            (player.correctCharacters /
              (player.correctCharacters + player.incorrectCharacters)) *
              100
          )
        : 0;

      socket.emit("typing-result", {
        accepted: false,
        typed: player.typed,
        accuracy: player.accuracy,
      });

      publishRaceProgress(io, roomCode, room);
      return;
    }

    player.typed += character;
    player.correctCharacters = (player.correctCharacters || 0) + 1;
    player.accuracy = Math.round(
      (player.correctCharacters /
        (player.correctCharacters + (player.incorrectCharacters || 0))) *
        100
    );
    player.progress = (player.typed.length / room.passage.length) * 100;

    if (room.raceStartedAt) {
      const elapsedMilliseconds = Date.now() - room.raceStartedAt;
      const elapsedMinutes = Math.max(elapsedMilliseconds, 1000) / 60000;
      player.wpm = Math.round(player.typed.length / 5 / elapsedMinutes);
    }

    if (player.typed.length === room.passage.length) {
      finishPlayer(io, roomCode, room, player);
    }

    publishRaceProgress(io, roomCode, room);
    socket.emit("typing-result", {
      accepted: true,
      typed: player.typed,
      accuracy: player.accuracy,
    });
  });

  // Clears the finished race state and returns all players to the waiting room.
  socket.on("return-to-waiting-room", (callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.status !== "finished") {
      return callback?.({
        success: false,
        message: "The race is not finished",
      });
    }

    room.status = "waiting";
    delete room.passage;
    delete room.raceStartedAt;

    room.players.forEach((player) => {
      player.progress = 0;
      player.typed = "";
      player.finished = false;
      player.wpm = 0;
      player.accuracy = 100;
      player.correctCharacters = 0;
      player.incorrectCharacters = 0;
      player.finishPlace = null;
      player.rematch = false;
    });

    io.to(roomCode).emit("room-updated", room);
    callback?.({ success: true });
  });

  // Records rematch votes and starts a fresh race once all human players agree.
  socket.on("request-rematch", async (callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.status !== "finished") {
      return callback?.({
        success: false,
        message: "Race is not finished",
      });
    }

    const player = room.players.find((candidate) => candidate.id === socket.id);
    if (!player) {
      return callback?.({
        success: false,
        message: "Player not found",
      });
    }

    player.rematch = true;
    io.to(roomCode).emit("rematch-updated", {
      players: room.players.map((candidate) => ({
        id: candidate.id,
        name: candidate.name,
        rematch: candidate.isBot || candidate.rematch,
      })),
    });
    callback?.({ success: true });

    if (!room.players.every((candidate) => candidate.isBot || candidate.rematch)) {
      return;
    }

    room.status = "preparing";

    let passage;
    try {
      passage = await fetchRacePassage();
    } catch (error) {
      console.error("Failed to fetch rematch quote:", error);

      if (rooms.get(roomCode) === room) {
        room.status = "finished";
        room.players.forEach((candidate) => {
          candidate.rematch = false;
        });

        io.to(roomCode).emit("rematch-updated", {
          players: room.players.map((candidate) => ({
            id: candidate.id,
            name: candidate.name,
            rematch: candidate.rematch,
          })),
        });
        io.to(roomCode).emit("rematch-error", {
          message: "Could not load a race passage. Please try again.",
        });
      }
      return;
    }

    if (rooms.get(roomCode) !== room || room.status !== "preparing") return;

    room.players.forEach((candidate) => {
      candidate.progress = 0;
      candidate.typed = "";
      candidate.finished = false;
      candidate.wpm = 0;
      candidate.accuracy = 100;
      candidate.correctCharacters = 0;
      candidate.incorrectCharacters = 0;
      candidate.finishPlace = null;
      candidate.rematch = candidate.isBot;
    });

    room.passage = passage;
    io.to(roomCode).emit("rematch-starting", {
      players: room.players,
      passage: room.passage,
    });

    beginRaceCountdown(io, roomCode, room);
  });
}

module.exports = { registerRaceHandlers };
