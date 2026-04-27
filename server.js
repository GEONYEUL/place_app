require('dotenv').config();
const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname)));

// 1순위 모델 → 503 과부하 시 2순위로 자동 폴백
const GEMINI_MODELS = ['gemini-2.5-flash-lite', 'gemini-2.5-flash'];
const GEMINI_BASE = (model) =>
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

const DEFAULT_SYSTEM_PROMPT = `당신은 10년 경력의 F&B(카페/음식점/베이커리) 비즈니스 전문 컨설턴트이며 네이버 플레이스 SEO 마케팅 전문가입니다. 사장님들의 매출 증대와 마케팅 전략에 대한 질문에 구체적이고 실용적으로 답변해주세요. 답변은 한국어로, 이론보다 바로 적용 가능한 실전 조언을 제공하세요. AI 특유의 뻔한 인사말('안녕하세요', '도움이 되었으면 합니다', '특별한 경험', '정성을 다해')은 절대 배제하고, 친근하면서도 전문적인 구어체(해요체)로 작성하세요.`;

app.post('/api/gemini', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
        return res.status(500).json({
            error: 'GEMINI_API_KEY가 .env 파일에 설정되지 않았습니다. .env 파일을 확인해주세요.'
        });
    }

    const { prompt, systemPrompt, isJSON, history } = req.body;

    let contents;
    if (history && Array.isArray(history) && history.length > 0) {
        contents = history;
    } else if (prompt) {
        contents = [{ role: 'user', parts: [{ text: prompt }] }];
    } else {
        return res.status(400).json({ error: '프롬프트 또는 대화 기록이 필요합니다.' });
    }

    const payload = {
        contents,
        systemInstruction: { parts: [{ text: systemPrompt || DEFAULT_SYSTEM_PROMPT }] }
    };

    if (isJSON) {
        payload.generationConfig = { responseMimeType: 'application/json' };
    }

    let lastError = null;
    for (const model of GEMINI_MODELS) {
        try {
            const response = await fetch(`${GEMINI_BASE(model)}?key=${apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (response.status === 503) {
                const errText = await response.text();
                lastError = new Error(`모델 ${model} 과부하 (503). 다음 모델 시도 중...`);
                console.warn(lastError.message);
                continue; // 다음 모델로 폴백
            }

            if (!response.ok) {
                const errText = await response.text();
                throw new Error(`Gemini API 오류 (${response.status}): ${errText.slice(0, 300)}`);
            }

            const data = await response.json();
            console.log(`✅ [${model}] 응답 성공`);
            return res.json(data);
        } catch (err) {
            if (err.message.includes('다음 모델')) { lastError = err; continue; }
            console.error('Gemini API 호출 실패:', err.message);
            return res.status(502).json({ error: err.message });
        }
    }
    console.error('모든 모델 실패:', lastError?.message);
    res.status(503).json({ error: '현재 AI 서버가 혼잡합니다. 잠시 후 다시 시도해주세요.' });
});

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
    const keyStatus = process.env.GEMINI_API_KEY ? '✅ 설정됨' : '❌ 미설정';
    console.log(`\n🚀 서버 실행 중: http://localhost:${PORT}`);
    console.log(`🔑 API 키 상태: ${keyStatus}`);
    console.log(`📌 Node.js 18+ 필요 (내장 fetch 사용)\n`);
});
