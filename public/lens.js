const dropArea = document.getElementById('dropArea');
const imagemInput = document.getElementById('imagemInput');
const previewImagem = document.getElementById('previewImagem');
const previewContainer = document.getElementById('previewContainer');
const btnEscolher = document.getElementById('btnEscolher');
const btnCamera = document.getElementById('btnCamera');
const btnAnalisar = document.getElementById('btnAnalisar');
const btnRemover = document.getElementById('btnRemover');
const loading = document.getElementById('loading');
const resultado = document.getElementById('resultado');
const resultadoConteudo = document.getElementById('resultadoConteudo');
const historicoEl = document.getElementById('historico');

let imagemAtual = null;
let videoStream = null;

// ==================== GROQ CONFIG ====================
const GROQ_API_KEY = 'REDACTED';
const MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';

// ==================== HISTÓRICO SEGURO ====================
let historico = [];

try {
    const saved = localStorage.getItem('lensHistorico');
    if (saved) {
        const parsed = JSON.parse(saved);
        historico = Array.isArray(parsed) ? parsed : [];
    }
} catch (e) {
    console.warn("Histórico corrompido. Iniciando novo.");
    localStorage.removeItem('lensHistorico');
    historico = [];
}

// Drag & Drop e escolha de arquivo
dropArea.addEventListener('dragover', e => { e.preventDefault(); dropArea.classList.add('dragover'); });
dropArea.addEventListener('dragleave', () => dropArea.classList.remove('dragover'));
dropArea.addEventListener('drop', e => {
    e.preventDefault();
    dropArea.classList.remove('dragover');
    handleFile(e.dataTransfer.files[0]);
});

btnEscolher.addEventListener('click', () => imagemInput.click());
imagemInput.addEventListener('change', e => e.target.files[0] && handleFile(e.target.files[0]));

function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) return alert('Selecione uma imagem válida.');

    const reader = new FileReader();
    reader.onload = e => {
        previewImagem.src = e.target.result;
        imagemAtual = e.target.result;
        previewContainer.classList.remove('hidden');
        dropArea.classList.add('hidden');
    };
    reader.readAsDataURL(file);
}

// ==================== CÂMERA ====================
btnCamera.addEventListener('click', async () => {
    try {
        videoStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "environment" }
        });

        const video = document.createElement('video');
        video.srcObject = videoStream;
        video.playsInline = true;
        video.autoplay = true;

        const modal = document.createElement('div');
        modal.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0,0,0,0.95); z-index: 1000; display: flex;
            flex-direction: column; align-items: center; justify-content: center;
        `;

        modal.innerHTML = `
            <p class="text-white mb-4 text-xl">Câmera aberta - Posicione o produto</p>
            <video id="cameraVideo" style="max-width: 90%; max-height: 70vh; border-radius: 16px;"></video>
            <div class="mt-6 flex gap-4">
                <button id="capturarBtn" class="px-8 py-4 bg-green-600 rounded-2xl text-xl font-medium">📸 Capturar Foto</button>
                <button id="cancelarBtn" class="px-8 py-4 bg-zinc-700 rounded-2xl text-xl font-medium">Cancelar</button>
            </div>
        `;
        document.body.appendChild(modal);

        const cameraVideo = modal.querySelector('#cameraVideo');
        cameraVideo.srcObject = videoStream;
        await cameraVideo.play();

        modal.querySelector('#capturarBtn').addEventListener('click', () => {
            const canvas = document.createElement('canvas');
            canvas.width = cameraVideo.videoWidth;
            canvas.height = cameraVideo.videoHeight;
            canvas.getContext('2d').drawImage(cameraVideo, 0, 0);

            const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
            previewImagem.src = dataUrl;
            imagemAtual = dataUrl;

            previewContainer.classList.remove('hidden');
            dropArea.classList.add('hidden');

            fecharCamera(modal);
        });

        modal.querySelector('#cancelarBtn').addEventListener('click', () => fecharCamera(modal));

    } catch (err) {
        console.error(err);
        alert('Não foi possível acessar a câmera. Verifique as permissões no navegador.');
    }
});

function fecharCamera(modal) {
    if (videoStream) {
        videoStream.getTracks().forEach(track => track.stop());
    }
    modal.remove();
}

btnRemover.addEventListener('click', () => {
    previewContainer.classList.add('hidden');
    dropArea.classList.remove('hidden');
    imagemAtual = null;
    resultado.classList.add('hidden');
});

// ==================== CHAMADA À API GROQ (MELHORADA) ====================
async function analisarImagem() {
    if (!imagemAtual) return alert('Envie uma imagem primeiro!');

    loading.classList.remove('hidden');
    resultado.classList.add('hidden');
    btnAnalisar.disabled = true;

    try {
        const base64Image = imagemAtual.split(',')[1];

        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${GROQ_API_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: MODEL,
                messages: [
                    {
                        role: "user",
                        content: [
                            { 
                                type: "text", 
                                text: `Você é um especialista em produtos com experiência em metrologia. Analise a imagem e retorne APENAS um JSON válido:

{
  "produto": "nome comercial exato",
  "marca": "marca",
  "categoria": "categoria",
  "confianca": número de 70 a 100,
  "precoEstimado": "faixa de preço em R$",
  "dimensoes": "medidas aproximadas em cm (ex: 14.8 x 7.2 x 0.85 cm). Use referência visual se houver (mão, dedo, objeto comum). Se não conseguir estimar, coloque 'Não identificável pela foto'",
  "cor": "cor principal",
  "material": "material predominante",
  "pesoEstimado": "peso aproximado em gramas ou kg",
  "descricao": "descrição comercial curta e persuasiva",
  "caracteristicas": ["característica 1", "característica 2", "característica 3"]
}

Seja o mais realista possível nas dimensões. Use objetos comuns da foto como escala se possível.` 
                            },
                            {
                                type: "image_url",
                                image_url: { url: `data:image/jpeg;base64,${base64Image}` }
                            }
                        ]
                    }
                ],
                temperature: 0.25,
                max_tokens: 850
            })
        });

        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || 'Erro na API Groq');

        const conteudo = data.choices[0].message.content;
        let resultadoIA;

        try {
            const jsonMatch = conteudo.match(/\{[\s\S]*\}/);
            resultadoIA = jsonMatch ? JSON.parse(jsonMatch[0]) : createFallbackResult(conteudo);
        } catch (e) {
            resultadoIA = createFallbackResult(conteudo);
        }

        mostrarResultado(resultadoIA);
        salvarNoHistorico(resultadoIA);

    } catch (error) {
        console.error(error);
        alert('Erro: ' + error.message);
    } finally {
        loading.classList.add('hidden');
        btnAnalisar.disabled = false;
    }
}

function createFallbackResult(text) {
    return {
        produto: "Produto detectado",
        marca: "Marca",
        categoria: "Produto",
        confianca: 75,
        precoEstimado: "R$ ---",
        descricao: text.substring(0, 280)
    };
}

function mostrarResultado(data) {
    resultado.classList.remove('hidden');
    resultadoConteudo.innerHTML = `
        <div class="bg-zinc-800 rounded-3xl p-7">
            <div class="flex justify-between items-start mb-6">
                <div>
                    <h3 class="text-3xl font-bold">${data.produto}</h3>
                    <p class="text-zinc-400 text-lg">${data.marca} • ${data.categoria}</p>
                </div>
                <div class="text-right">
                    <div class="text-emerald-400 font-mono text-4xl font-bold">${data.confianca}%</div>
                    <div class="text-xs tracking-widest">CONFIANÇA</div>
                </div>
            </div>

            <p class="text-zinc-300 text-lg leading-relaxed mb-6">${data.descricao}</p>

            <div class="grid grid-cols-2 gap-4 text-sm mb-6">
                ${data.dimensoes ? `<div><span class="text-zinc-400">Dimensões:</span><br>${data.dimensoes}</div>` : ''}
                ${data.cor ? `<div><span class="text-zinc-400">Cor:</span><br>${data.cor}</div>` : ''}
                ${data.material ? `<div><span class="text-zinc-400">Material:</span><br>${data.material}</div>` : ''}
            </div>

            ${data.caracteristicas && data.caracteristicas.length ? `
            <div class="mb-6">
                <p class="text-zinc-400 mb-2">Principais características:</p>
                <ul class="list-disc pl-5 space-y-1 text-zinc-300">
                    ${data.caracteristicas.map(c => `<li>${c}</li>`).join('')}
                </ul>
            </div>` : ''}

            <div class="pt-6 border-t border-zinc-700 flex justify-between items-center">
                <div>
                    <span class="block text-zinc-400 text-sm">Preço estimado</span>
                    <p class="text-3xl font-bold">${data.precoEstimado}</p>
                </div>
                <button onclick="window.open('https://www.google.com/search?q=' + encodeURIComponent('${data.produto} ${data.marca}'), '_blank')" 
                        class="px-8 py-3.5 bg-white text-black rounded-2xl font-medium hover:bg-zinc-100 transition-all">
                    🔎 Ver opções de compra
                </button>
            </div>
        </div>
    `;
}

function salvarNoHistorico(data) {
    historico.unshift({ ...data, data: new Date().toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'}) });
    if (historico.length > 6) historico.pop();
    localStorage.setItem('lensHistorico', JSON.stringify(historico));
    renderHistorico();
}

function renderHistorico() {
    historicoEl.innerHTML = historico.length === 0 
        ? `<p class="text-zinc-500 text-sm">Nenhuma análise ainda...</p>`
        : historico.map(item => `
            <div class="flex gap-3 bg-zinc-800/50 p-3 rounded-2xl hover:bg-zinc-700 cursor-pointer transition-all">
                <div class="text-2xl">📦</div>
                <div class="flex-1">
                    <p class="font-medium">${item.produto}</p>
                    <p class="text-xs text-zinc-500">${item.data}</p>
                </div>
                <div class="text-emerald-400 font-bold">${item.confianca}%</div>
            </div>
        `).join('');
}

// Inicialização
btnAnalisar.addEventListener('click', analisarImagem);
renderHistorico();