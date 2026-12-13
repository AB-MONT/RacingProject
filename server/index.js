const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const { registerRaceHandlers } = require("./races");
const { registerRoomHandlers } = require("./rooms");

// Set up the HTTP server, Socket.IO transport, and allowed frontend origins.
const app = express();
const server = http.createServer(app);
const allowedOrigins = (
  process.env.CLIENT_URL || "http://localhost:5173"
)
  .split(",")
  .map((origin) => origin.trim());

app.use(cors({ origin: allowedOrigins }));

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
  },
});

io.on("connection", (socket) => {
  console.log("Player connected:", socket.id);
  // Attach room and race event handlers to each connected player.
  registerRoomHandlers(io, socket);
  registerRaceHandlers(io, socket);
});

// Health-check endpoint for confirming that the game server is running.
app.get("/", (req, res) => {
  res.send("MontanaDrift multiplayer server is running!");
});

const port = process.env.PORT || 3001;

// Start accepting HTTP and WebSocket connections.
server.listen(port, () => {
  console.log(`MontanaDrift multiplayer server running on port ${port}`);
});
