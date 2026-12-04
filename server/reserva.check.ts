/**
 * Conferência do cálculo da des-reserva (sem banco):
 *   npx tsx server/reserva.check.ts
 */
import assert from 'node:assert/strict';
import { qtdDesreserva, qtdProporcional, infoOp, campoInstantaneo } from './reserva.js';

// Nunca desreserva mais do que está pendente na reserva
assert.equal(qtdDesreserva(10, 4), 4);
assert.equal(qtdDesreserva(3, 10), 3);
assert.equal(qtdDesreserva(5, 5), 5);

// Nunca negativo, nem com lixo na entrada
assert.equal(qtdDesreserva(-5, 10), 0);
assert.equal(qtdDesreserva(10, -1), 0);
assert.equal(qtdDesreserva(10, 0), 0);
assert.equal(qtdDesreserva(NaN as any, 10), 0);
assert.equal(qtdDesreserva(10, undefined as any), 0);

// Seis casas, como o DECIMAL(20,6) do ReservaCardex
assert.equal(qtdDesreserva(1.00000049, 99), 1);
assert.equal(qtdDesreserva(0.1 + 0.2, 99), 0.3);

// Usuário editou a quantidade na OP: desreserva proporcional ao importado
assert.equal(qtdProporcional(100, 100, 50), 50);
assert.equal(qtdProporcional(100, 100, 100), 100);
assert.equal(qtdProporcional(12, 6, 3), 6); // DAV em dúzias, OP em unidades
assert.equal(qtdProporcional(100, 0, 50), 100); // sem base: mantém a qtd do DAV
assert.equal(qtdProporcional(100, 100, -1), 0);

// Cada documento mexe no seu campo de reserva instantânea
assert.equal(campoInstantaneo('D'), 'RESV_DAV');
assert.equal(campoInstantaneo('O'), 'RESV_OS');

// Rastro da OP no movimento de des-reserva
assert.equal(infoOp(123), 'PR000123');
assert.equal(infoOp(1234567), 'PR1234567');

console.log('reserva.ts: ok');
