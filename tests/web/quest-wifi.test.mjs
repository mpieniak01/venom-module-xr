import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { checkAddresses, relay } from '../../scripts/quest_wifi.mjs';

const pc = '192.168.1.179';
const quest = '192.168.1.34';

test('only distinct private IPv4 addresses can be configured', () => {
  for (const address of ['0.0.0.0', '127.0.0.1', '172.32.0.2', '8.8.8.8', '::', '192.168.1.333']) {
    assert.throws(() => checkAddresses(address, quest));
    assert.throws(() => checkAddresses(pc, address));
  }
  assert.throws(() => checkAddresses(pc, pc));
  checkAddresses(pc, quest);
  checkAddresses('10.0.0.1', '10.0.0.2');
  checkAddresses('172.31.0.1', '172.31.0.2');
});

class Socket extends EventEmitter {
  constructor(address) {
    super();
    this.remoteAddress = address;
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.emit('close');
  }
  pipe(to) {
    this.to = to;
    return to;
  }
  setNoDelay() {}
  setTimeout() {}
}

test('closed by default, denies other peers and disconnects on loss of private Wi-Fi', () => {
  const connections = [];
  const { server, setAllowed } = relay(quest, options => {
    assert.deepEqual(options, { host: '127.0.0.1', port: 3443 });
    const socket = new Socket('127.0.0.1');
    connections.push(socket);
    return socket;
  });
  function incoming(address) {
    const socket = new Socket(address);
    server.emit('connection', socket);
    return socket;
  }
  assert.ok(incoming(quest).destroyed);
  setAllowed(true);
  assert.ok(incoming('192.168.1.35').destroyed);
  assert.equal(connections.length, 0);
  const first = incoming(quest);
  const second = incoming(quest);
  assert.equal(first.to, connections[0]);
  assert.equal(connections[0].to, first);
  connections[0].emit('error', new Error('Caddy closed'));
  assert.ok(first.destroyed);
  assert.ok(!second.destroyed);
  setAllowed(false);
  assert.ok(second.destroyed);
  assert.ok(connections[1].destroyed);
  assert.ok(incoming(quest).destroyed);
  setAllowed(true);
  incoming(quest).destroy();
  assert.ok(connections[2].destroyed);
});
