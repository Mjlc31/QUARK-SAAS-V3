import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import spinAgent from './spinAgent.js';

function createMockGenAI({ onGenerateContent, onSendMessage } = {}) {
    return {
        getGenerativeModel: () => ({
            generateContent: async (prompt) => {
                if (!onGenerateContent) {
                    return { response: { text: () => 'Resumo padrão de teste.' } };
                }
                const text = await onGenerateContent(prompt);
                return { response: { text: () => text } };
            },
            startChat: ({ history }) => ({
                sendMessage: async (msg) => {
                    const text = await onSendMessage(msg, history);
                    return { response: { text: () => text } };
                },
            }),
        }),
    };
}

beforeEach(() => {
    spinAgent.__setTestHooks({
        reset: true,
        delayMs: 0,
        supabaseClient: null,
        genAIClient: createMockGenAI(),
    });
});

afterEach(() => {
    spinAgent.__setTestHooks({ reset: true });
});

test('generateSuggestionForHuman returns null for empty input without calling Gemini', async () => {
    let calls = 0;
    spinAgent.__setTestHooks({
        genAIClient: createMockGenAI({
            onGenerateContent: () => {
                calls += 1;
                return 'ignored';
            },
        }),
    });

    assert.equal(await spinAgent.generateSuggestionForHuman([]), null);
    assert.equal(await spinAgent.generateSuggestionForHuman(null), null);
    assert.equal(calls, 0);
});

test('generateSuggestionForHuman retries transient failures up to 3 times and returns trimmed text', async () => {
    let attempts = 0;
    let capturedPrompt = '';
    const messages = Array.from({ length: 20 }, (_, i) => ({
        fromMe: i % 2 === 1,
        body: `Mensagem ${i + 1}`,
    }));

    spinAgent.__setTestHooks({
        genAIClient: createMockGenAI({
            onGenerateContent: (prompt) => {
                attempts += 1;
                capturedPrompt = prompt;
                if (attempts < 3) throw new Error(`Transient ${attempts}`);
                return '  Podemos agendar sua visita gratuita amanhã?  ';
            },
        }),
    });

    const suggestion = await spinAgent.generateSuggestionForHuman(messages);
    assert.equal(attempts, 3);
    assert.equal(suggestion, 'Podemos agendar sua visita gratuita amanhã?');
    assert.ok(!capturedPrompt.includes('Mensagem 5\n'));
    assert.ok(capturedPrompt.includes('Mensagem 6'));
    assert.ok(capturedPrompt.includes('Mensagem 20'));
});

test('generateSuggestionForHuman returns null after exhausting all 3 attempts', async () => {
    let attempts = 0;
    spinAgent.__setTestHooks({
        genAIClient: createMockGenAI({
            onGenerateContent: () => {
                attempts += 1;
                throw new Error('Always fails');
            },
        }),
    });

    const result = await spinAgent.generateSuggestionForHuman([{ fromMe: false, body: 'Oi' }]);
    assert.equal(attempts, 3);
    assert.equal(result, null);
});

test('generateReply parses JSON, handles markdown fences, updates context and stats', async () => {
    let callIdx = 0;
    spinAgent.__setTestHooks({
        genAIClient: createMockGenAI({
            onSendMessage: () => {
                callIdx += 1;
                if (callIdx === 1) {
                    return JSON.stringify({
                        phase: 'qualify',
                        message: 'Qual o valor médio da sua conta?',
                        transferToHuman: false,
                        billValue: 850,
                        city: 'Maceió',
                        sendProposalLink: true,
                    });
                }
                return '```json\n{"phase":"confirmed","message":"Visita confirmada!","transferToHuman":false,"billValue":850,"city":"Maceió","sendProposalLink":false}\n```';
            },
        }),
    });

    const first = await spinAgent.generateReply('5582999990001@c.us', 'Maria', 'Quero orçamento');
    assert.deepEqual(first, { text: 'Qual o valor médio da sua conta?', sendProposalLink: true });
    assert.deepEqual(spinAgent.getContactContext('5582999990001@c.us'), {
        phase: 'qualify',
        billValue: 850,
        city: 'Maceió',
        disqualified: false,
        visitScheduled: false,
        transferToHuman: false,
    });

    const second = await spinAgent.generateReply('5582999990001@c.us', 'Maria', 'Quarta às 14h');
    assert.deepEqual(second, { text: 'Visita confirmada!', sendProposalLink: false });

    const thirdAfterConfirmed = await spinAgent.generateReply('5582999990001@c.us', 'Maria', 'Obrigado');
    assert.equal(thirdAfterConfirmed, null);

    const stats = spinAgent.getStats();
    assert.equal(stats.total, 1);
    assert.equal(stats.scheduled, 1);
});

test('generateReply skips paused contacts, auto-pauses on transferToHuman, and recovers mutex after errors', async () => {
    const id = '5582999990002@c.us';
    spinAgent.pauseContact(id);
    assert.equal(spinAgent.isContactPaused(id), true);
    assert.equal(await spinAgent.generateReply(id, 'João', 'Oi'), null);

    spinAgent.resumeContact(id);
    assert.equal(spinAgent.isContactPaused(id), false);

    let failCount = 0;
    spinAgent.__setTestHooks({
        genAIClient: createMockGenAI({
            onSendMessage: () => {
                failCount += 1;
                throw new Error('Gemini unavailable');
            },
        }),
    });
    assert.equal(await spinAgent.generateReply(id, 'João', 'Oi'), null);
    assert.equal(failCount, 3);

    spinAgent.__setTestHooks({
        genAIClient: createMockGenAI({
            onSendMessage: () => JSON.stringify({
                phase: 'qualify',
                message: 'Vou transferir você.',
                transferToHuman: true,
                billValue: null,
                city: null,
            }),
        }),
    });
    const transferred = await spinAgent.generateReply(id, 'João', 'Quero falar com vendedor');
    assert.equal(transferred, null);
    assert.equal(spinAgent.isContactPaused(id), true);
    assert.equal(spinAgent.getContactContext(id).transferToHuman, true);
});

test('syncProductSheet parses mocked CSV rows into getPriceTable safely', async () => {
    const originalFetch = globalThis.fetch;
    const originalEnvUrl = process.env.SHEETS_CSV_URL;
    process.env.SHEETS_CSV_URL = 'https://example.test/prices.csv';

    const csv = [
        '200,,',
        '"9500.00",,"10500.00"',
        '400,,',
        '"11500.00",,"12800.00"',
        '600,,',
        '"14500.00",,"16200.00"',
    ].join('\n');

    globalThis.fetch = async () => ({ ok: true, text: async () => csv });

    try {
        await spinAgent.syncProductSheet();
        const table = spinAgent.getPriceTable();
        assert.equal(table.length, 3);
        assert.deepEqual(table[0], { kwh: 200, avista: 9500, financiado: 10500 });
    } finally {
        globalThis.fetch = originalFetch;
        if (originalEnvUrl === undefined) delete process.env.SHEETS_CSV_URL;
        else process.env.SHEETS_CSV_URL = originalEnvUrl;
    }
});
