// Lightweight TCP proxy: forwards 0.0.0.0:30082 -> 192.168.49.2:30082
// Run with: nohup node tcp-proxy.cjs > /tmp/tcp-proxy.log 2>&1 &
const net = require('net');

const LISTEN_PORT = 30082;
const TARGET_HOST = '192.168.49.2';
const TARGET_PORT = 30082;

const server = net.createServer((clientSocket) => {
  const targetSocket = net.connect(TARGET_PORT, TARGET_HOST, () => {
    clientSocket.pipe(targetSocket);
    targetSocket.pipe(clientSocket);
  });

  targetSocket.on('error', (err) => {
    console.error('[' + new Date().toISOString() + '] Target error: ' + err.message);
    clientSocket.destroy();
  });

  clientSocket.on('error', (err) => {
    console.error('[' + new Date().toISOString() + '] Client error: ' + err.message);
    targetSocket.destroy();
  });

  clientSocket.on('close', () => targetSocket.destroy());
  targetSocket.on('close', () => clientSocket.destroy());
});

server.listen(LISTEN_PORT, '0.0.0.0', () => {
  console.log('TCP proxy: 0.0.0.0:' + LISTEN_PORT + ' -> ' + TARGET_HOST + ':' + TARGET_PORT);
});
