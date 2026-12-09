
const express = require("express");
const cors = require("cors");
const qrcode = require("qrcode-terminal");
const { Client, LocalAuth } = require("whatsapp-web.js");

const app = express();
const PORTA = 3000;

// ==========================================
// CONEXÃO COM A FILA DO GOOGLE APPS SCRIPT
// ==========================================

const API_URL = "https://script.google.com/macros/s/AKfycbwIxZ3SE4SgSN-1SzuCrQ03g-mE5VJgYO2tRXdk_D2aQeuK1FGGn2VO4ooebwKEmQ3J/exec";

// Use exatamente o mesmo valor cadastrado
// em WHATSAPP_WEB_QUEUE_TOKEN no Apps Script.
const TOKEN_FILA = "HidraumanWebWhats2210";

app.use(cors({
  origin: [
    "http://localhost:5000",
    "http://127.0.0.1:5000",
    "https://consulta-estoque-app.web.app"
  ]
}));

app.use(express.json());

let whatsappConectado = false;

const cliente = new Client({
  authStrategy: new LocalAuth({
    clientId: "hidrauman-teste"
  }),
  puppeteer: {
    headless: false,
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  }
});

cliente.on("qr", (qr) => {
  console.log("ESCANEIE O QR CODE:");
  qrcode.generate(qr, { small: true });
});

cliente.on("authenticated", () => {
  console.log("WhatsApp autenticado.");
});

cliente.on("ready", () => {
  whatsappConectado = true;

  console.log("WHATSAPP HIDRAUMAN CONECTADO!");

  iniciarFilaWhatsWeb();
});

cliente.on("auth_failure", (msg) => {
  whatsappConectado = false;
  console.error("Falha na autenticação:", msg);
});

cliente.on("disconnected", (motivo) => {
  whatsappConectado = false;
  console.log("WhatsApp desconectado:", motivo);
});

app.get("/api/status", (req, res) => {
  res.json({
    conectado: whatsappConectado
  });
});

app.post("/api/send", async (req, res) => {
  try {
    if (!whatsappConectado) {
      return res.status(503).json({
        success: false,
        erro: "WhatsApp não está conectado."
      });
    }

    const telefone = String(req.body.telefone || "")
      .replace(/\D/g, "");

    const mensagem = String(req.body.mensagem || "").trim();

    if (!/^55\d{10,11}$/.test(telefone) || !mensagem) {
      return res.status(400).json({
        success: false,
        erro: "Telefone inválido ou mensagem vazia."
      });
    }

    const contato = await cliente.getNumberId(telefone);

    if (!contato) {
      return res.status(404).json({
        success: false,
        erro: "Número não encontrado no WhatsApp."
      });
    }

    const resultado = await cliente.sendMessage(
      contato._serialized,
      mensagem
    );

    console.log("Mensagem enviada para:", telefone);
    console.log("ID:", resultado.id._serialized);

    return res.json({
      success: true,
      mensagem: "Mensagem enviada pelo WhatsApp Web."
    });

  } catch (erro) {
    console.error("Erro no envio:", erro);

    return res.status(500).json({
      success: false,
      erro: "Falha ao enviar mensagem."
    });
  }
});

// ==========================================
// FILA AUTOMÁTICA WHATSAPP WEB
// ==========================================

let filaWhatsEmExecucao = false;

async function consultarFilaWhatsWeb() {
  const url = new URL(API_URL);

  url.searchParams.set("action", "buscarfilawhatsweb");
  url.searchParams.set("token", TOKEN_FILA);

  const resposta = await fetch(url.toString());
  const dados = await resposta.json();

  if (!dados.success) {
    throw new Error(dados.erro || "Falha ao consultar fila.");
  }

  return dados.mensagem;
}

async function finalizarMensagemWhatsWeb(
  id,
  status,
  resultado,
  whatsappId = ""
) {
  const url = new URL(API_URL);

  url.searchParams.set("action", "finalizarfilawhatsweb");
  url.searchParams.set("token", TOKEN_FILA);
  url.searchParams.set("id", id);
  url.searchParams.set("status", status);
  url.searchParams.set("resultado", resultado);
  url.searchParams.set("whatsappId", whatsappId);

  const resposta = await fetch(url.toString());
  const dados = await resposta.json();

  if (!dados.success) {
    throw new Error(
      dados.erro || "Não foi possível atualizar a fila."
    );
  }

  return dados;
}

async function processarFilaWhatsWeb() {
  if (filaWhatsEmExecucao || !whatsappConectado) {
    return;
  }

  filaWhatsEmExecucao = true;

  try {
    const mensagem = await consultarFilaWhatsWeb();

    if (!mensagem) {
      return;
    }

    console.log("----------------------------------");
    console.log("NOVA MENSAGEM NA FILA");
    console.log("ID:", mensagem.id);
    console.log("Telefone:", mensagem.telefone);

    try {
      const telefone = String(mensagem.telefone || "")
        .replace(/\D/g, "");

      const contato = await cliente.getNumberId(telefone);

      if (!contato) {
        throw new Error(
          "Número não encontrado no WhatsApp."
        );
      }

      const resultado = await cliente.sendMessage(
        contato._serialized,
        mensagem.texto
      );

      const whatsappId =
        resultado?.id?._serialized || "";

      await finalizarMensagemWhatsWeb(
        mensagem.id,
        "ENVIADO",
        "Mensagem enviada pelo WhatsApp Web.",
        whatsappId
      );

      console.log("MENSAGEM ENVIADA COM SUCESSO!");
      console.log("ID WHATSAPP:", whatsappId);

    } catch (erroEnvio) {
      console.error("ERRO NO ENVIO:", erroEnvio.message);

      try {
        await finalizarMensagemWhatsWeb(
          mensagem.id,
          "ERRO",
          erroEnvio.message
        );
      } catch (erroFila) {
        console.error(
          "Não foi possível atualizar a fila:",
          erroFila.message
        );
      }
    }

  } catch (erro) {
    console.error(
      "ERRO AO CONSULTAR FILA:",
      erro.message
    );

  } finally {
    filaWhatsEmExecucao = false;
  }
}

function iniciarFilaWhatsWeb() {
  console.log("FILA WHATSAPP WEB INICIADA.");

  const consultar = async () => {
    if (whatsappConectado) {
      await processarFilaWhatsWeb();
    }

    setTimeout(consultar, 5000);
  };

  consultar();
}

app.listen(PORTA, "127.0.0.1", () => {
  console.log("==================================");
  console.log("WHATSAPP HIDRAUMAN - TESTE");
  console.log("Servidor: http://localhost:" + PORTA);
  console.log("==================================");

  cliente.initialize().catch((erro) => {
    console.error("Erro ao iniciar WhatsApp:", erro);
  });
});
