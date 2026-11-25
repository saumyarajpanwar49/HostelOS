const net = require('net');

function startSmtpSimulator() {
  const capturedEmails = [];
  const sockets = new Set();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));

    let buffer = '';
    let inData = false;
    let authStage = null; // null | 'login_user' | 'login_pass'
    let currentMail = { from: '', to: [], rawLines: [] };

    const send = (line) => {
      if (!socket.destroyed) socket.write(`${line}\r\n`);
    };

    send('220 localhost ESMTP HostelOS-Test');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (buffer.includes('\n')) {
        const idx = buffer.indexOf('\n');
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);

        if (inData) {
          if (line === '.') {
            inData = false;
            capturedEmails.push({
              from: currentMail.from,
              to: currentMail.to,
              raw: currentMail.rawLines.join('\n')
            });
            currentMail = { from: '', to: [], rawLines: [] };
            send('250 2.0.0 OK queued');
          } else {
            currentMail.rawLines.push(line.startsWith('..') ? line.slice(1) : line);
          }
          continue;
        }

        if (authStage === 'login_user') {
          authStage = 'login_pass';
          send('334 UGFzc3dvcmQ6'); // Password:
          continue;
        }
        if (authStage === 'login_pass') {
          authStage = null;
          send('235 2.7.0 Authentication successful');
          continue;
        }

        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO ') || upper.startsWith('HELO ')) {
          send('250-localhost');
          send('250 AUTH PLAIN LOGIN');
        } else if (upper.startsWith('AUTH PLAIN')) {
          send('235 2.7.0 Authentication successful');
        } else if (upper === 'AUTH LOGIN') {
          authStage = 'login_user';
          send('334 VXNlcm5hbWU6'); // Username:
        } else if (upper.startsWith('MAIL FROM:')) {
          currentMail.from = line.slice(10).trim();
          send('250 2.1.0 OK');
        } else if (upper.startsWith('RCPT TO:')) {
          currentMail.to.push(line.slice(8).trim());
          send('250 2.1.5 OK');
        } else if (upper === 'DATA') {
          inData = true;
          send('354 End data with <CR><LF>.<CR><LF>');
        } else if (upper === 'RSET') {
          currentMail = { from: '', to: [], rawLines: [] };
          send('250 OK');
        } else if (upper === 'NOOP') {
          send('250 OK');
        } else if (upper === 'QUIT') {
          send('221 2.0.0 Bye');
          socket.end();
        } else {
          send('250 OK');
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        host: '127.0.0.1',
        port: addr.port,
        capturedEmails,
        close() {
          for (const s of sockets) s.destroy();
          return new Promise((r) => server.close(r));
        }
      });
    });
  });
}

function extractOtpFromEmail(emailObj) {
  const raw = String(emailObj?.raw || '').replace(/=\r?\n/g, '');
  const match = raw.match(/\b(\d{6})\b/);
  return match ? match[1] : null;
}

module.exports = { startSmtpSimulator, extractOtpFromEmail };

