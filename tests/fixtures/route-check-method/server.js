const express = require("express");

const app = express();

app.get("/api/users/:id", (_request, response) => {
  response.json({ ok: true });
});

app.get("/api/health", (_request, response) => {
  response.json({ ok: true });
});
