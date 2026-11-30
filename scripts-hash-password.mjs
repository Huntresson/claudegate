import bcrypt from 'bcryptjs';

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    if (!input.isTTY || typeof input.setRawMode !== 'function') {
      reject(new Error('Executa este comando num terminal interativo.'));
      return;
    }
    const wasRaw = input.isRaw;
    let bytes = Buffer.alloc(0);
    process.stdout.write(question);
    input.setRawMode(true);
    input.resume();

    const cleanup = () => {
      input.off('data', onData);
      input.setRawMode(Boolean(wasRaw));
      input.pause();
      process.stdout.write('\n');
    };
    const onData = (chunk) => {
      for (const byte of chunk) {
        if (byte === 3) {
          cleanup();
          reject(new Error('Operação cancelada.'));
          return;
        }
        if (byte === 13 || byte === 10) {
          cleanup();
          resolve(bytes.toString('utf8'));
          return;
        }
        if (byte === 8 || byte === 127) {
          const chars = [...bytes.toString('utf8')];
          chars.pop();
          bytes = Buffer.from(chars.join(''), 'utf8');
        } else if (byte >= 32) {
          bytes = Buffer.concat([bytes, Buffer.from([byte])]);
        }
      }
    };
    input.on('data', onData);
  });
}

try {
  const password = await promptHidden('Password (mínimo 14 caracteres): ');
  if (password.length < 14 || password.length > 200) throw new Error('A password deve ter entre 14 e 200 caracteres.');
  console.log(await bcrypt.hash(password, 12));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Erro ao gerar hash.');
  process.exitCode = 1;
}
