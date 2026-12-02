"use strict";

    const app = document.getElementById("app");
    const elements = {
      clockTime: document.getElementById("clockTime"),
      clockDate: document.getElementById("clockDate"),
      muteButton: document.getElementById("muteButton"),
      muteLabel: document.getElementById("muteLabel"),
      micDot: document.getElementById("micDot"),
      micStatus: document.getElementById("micStatus"),
      apiDot: document.getElementById("apiDot"),
      apiStatus: document.getElementById("apiStatus"),
      batteryText: document.getElementById("batteryText"),
      batteryLevel: document.getElementById("batteryLevel"),
      stateDot: document.getElementById("stateDot"),
      stateText: document.getElementById("stateText"),
      stateHint: document.getElementById("stateHint"),
      userText: document.getElementById("userText"),
      assistantText: document.getElementById("assistantText"),
      conversation: document.getElementById("conversation"),
      memoryCount: document.getElementById("memoryCount"),
      commandInput: document.getElementById("commandInput"),
      drawerBackdrop: document.getElementById("drawerBackdrop"),
      apiKeyInput: document.getElementById("apiKeyInput"),
      keyMessage: document.getElementById("keyMessage")
    };

    const API_KEY_STORAGE = "jarvis.gemini.apiKey";
    const SYSTEM_PROMPT = "Você é o J.A.R.V.I.S., um assistente de IA pessoal sofisticado, leal, direto e prestativo. Responda sempre em português do Brasil, de forma concisa (máximo de 3 frases), natural para ser lida em voz alta. Nunca use formatação markdown, asteriscos, emojis ou listas.";
    const conversationHistory = [];
    let apiKey = "";
    let recognition = null;
    let recognitionAvailable = false;
    let recognitionRunning = false;
    let muted = false;
    let awaitingCommand = false;
    let state = "idle";
    let selectedVoice = null;
    let lastSpokenText = "";

    function setState(nextState, message, hint) {
      state = nextState;
      app.dataset.state = nextState;
      elements.stateText.textContent = message;
      elements.stateHint.textContent = hint;
      elements.stateDot.className = "dot " + (nextState === "error" ? "offline" : nextState === "listening" ? "warning" : "online");
    }

    function setTranscript(target, text, isPlaceholder) {
      target.textContent = text;
      target.classList.toggle("conversation-placeholder", Boolean(isPlaceholder));
      elements.conversation.scrollTop = elements.conversation.scrollHeight;
    }

    function updateClock() {
      const now = new Date();
      elements.clockTime.textContent = now.toLocaleTimeString("pt-BR", { hour12: false });
      elements.clockDate.textContent = now.toLocaleDateString("pt-BR", {
        weekday: "long", day: "2-digit", month: "long", year: "numeric"
      });
    }
    updateClock();
    window.setInterval(updateClock, 1000);

    function updateApiStatus() {
      const configured = Boolean(apiKey);
      elements.apiStatus.textContent = configured ? "Configurada" : "Sem chave";
      elements.apiDot.className = "dot " + (configured ? "online" : "warning");
    }

    function loadApiKey() {
      try {
        apiKey = window.localStorage.getItem(API_KEY_STORAGE) || "";
        elements.apiKeyInput.value = apiKey;
      } catch (error) {
        elements.keyMessage.textContent = "O armazenamento local está indisponível neste navegador.";
      }
      updateApiStatus();
    }
    loadApiKey();

    function updateMemoryCount() {
      elements.memoryCount.textContent = "MEMÓRIA " + String(conversationHistory.length).padStart(2, "0") + "/06";
    }

    function speak(text) {
      if (!("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      lastSpokenText = text;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "pt-BR";
      utterance.rate = 1;
      utterance.pitch = 0.92;
      if (selectedVoice) utterance.voice = selectedVoice;
      utterance.onstart = function () {
        if (lastSpokenText === text) setState("speaking", "Falando", "Clique no núcleo ou diga “Jarvis, pare” para interromper.");
      };
      utterance.onend = function () {
        if (lastSpokenText === text && state === "speaking") setState("idle", "Em repouso", "Diga “Jarvis” ou clique no núcleo para iniciar um comando.");
      };
      utterance.onerror = function () {
        if (lastSpokenText === text && state === "speaking") setState("idle", "Em repouso", "A resposta está disponível na tela.");
      };
      window.speechSynthesis.speak(utterance);
    }

    function chooseVoice() {
      if (!("speechSynthesis" in window)) return;
      const voices = window.speechSynthesis.getVoices();
      const portuguese = voices.filter(function (voice) { return /^pt(-|_)/i.test(voice.lang); });
      const brazilian = portuguese.filter(function (voice) { return /^pt(-|_)br$/i.test(voice.lang); });
      const maleHints = /male|mascul|daniel|ricardo|antonio|antônio|felipe|jorge|bruno|paulo/i;
      const candidates = brazilian.length ? brazilian : portuguese;
      selectedVoice = candidates.find(function (voice) { return maleHints.test(voice.name); }) ||
        candidates.find(function (voice) { return voice.localService; }) || candidates[0] || null;
    }
    if ("speechSynthesis" in window) {
      chooseVoice();
      window.speechSynthesis.addEventListener("voiceschanged", chooseVoice);
    }

    function normalize(text) {
      return text.toLocaleLowerCase("pt-BR")
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[.,!?;:]/g, " ").replace(/\s+/g, " ").trim();
    }

    function stopSpeaking() {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      lastSpokenText = "";
      if (state === "speaking") setState("idle", "Em repouso", "Fala interrompida.");
    }

    function stopRecognition() {
      if (recognition && recognitionRunning) {
        try { recognition.stop(); } catch (error) {}
      }
    }

    function startRecognition() {
      if (!recognitionAvailable || muted || recognitionRunning) return;
      try {
        recognition.start();
      } catch (error) {
        if (error.name !== "InvalidStateError") {
          elements.micStatus.textContent = "Falha ao iniciar";
          elements.micDot.className = "dot offline";
        }
      }
    }

    function initializeRecognition() {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRecognition) {
        elements.micStatus.textContent = "Não suportado";
        elements.micDot.className = "dot warning";
        document.getElementById("speechEngine").textContent = "Indisponível";
        elements.stateHint.textContent = "Reconhecimento de voz indisponível. Use o campo de texto abaixo.";
        return;
      }

      recognitionAvailable = true;
      recognition = new SpeechRecognition();
      recognition.lang = "pt-BR";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = function () {
        recognitionRunning = true;
        elements.micStatus.textContent = muted ? "Mutado" : "Escutando";
        elements.micDot.className = "dot " + (muted ? "" : "online");
      };
      recognition.onend = function () {
        recognitionRunning = false;
        if (!muted) window.setTimeout(startRecognition, 350);
        else {
          elements.micStatus.textContent = "Mutado";
          elements.micDot.className = "dot warning";
        }
      };
      recognition.onerror = function (event) {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          elements.micStatus.textContent = "Permissão negada";
          elements.micDot.className = "dot offline";
          setState("error", "Microfone bloqueado", "Permita o acesso ao microfone nas configurações do navegador e recarregue a página.");
          muted = true;
          updateMuteButton();
        } else if (event.error !== "no-speech" && event.error !== "aborted") {
          elements.micStatus.textContent = "Reconectando";
          elements.micDot.className = "dot warning";
        }
      };
      recognition.onresult = function (event) {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const transcript = event.results[i][0].transcript.trim();
          if (event.results[i].isFinal) handleRecognizedText(transcript);
          else interim += transcript;
        }
        if (interim && awaitingCommand) setTranscript(elements.userText, interim, false);
      };

      startRecognition();
    }
    initializeRecognition();

    function updateMuteButton() {
      elements.muteButton.setAttribute("aria-pressed", String(muted));
      elements.muteButton.setAttribute("aria-label", muted ? "Desmutar microfone" : "Mutar microfone");
      elements.muteLabel.textContent = muted ? "MICROFONE MUTADO" : "MICROFONE ATIVO";
      if (muted) {
        stopRecognition();
        elements.micStatus.textContent = "Mutado";
        elements.micDot.className = "dot warning";
        awaitingCommand = false;
        if (state === "listening") setState("idle", "Em repouso", "Microfone mutado. Clique no núcleo ou desmute para falar.");
      } else {
        elements.micStatus.textContent = "Conectando";
        elements.micDot.className = "dot warning";
        startRecognition();
      }
    }
    elements.muteButton.addEventListener("click", function () {
      muted = !muted;
      updateMuteButton();
    });

    function handleRecognizedText(transcript) {
      const clean = transcript.trim();
      if (!clean) return;
      const normalized = normalize(clean);
      const wakeMatch = normalized.match(/\b(?:ei\s+)?jarvis\b/);
      const stopCommand = /\b(?:pare|para|parar|silencio|cala)\b/.test(normalized);

      if (wakeMatch && stopCommand) {
        setTranscript(elements.userText, clean, false);
        stopSpeaking();
        awaitingCommand = false;
        setState("idle", "Em repouso", "Fala interrompida por comando de voz.");
        return;
      }

      if (wakeMatch) {
        const rawWakeMatch = clean.match(/(?:ei\s+)?jarvis\b/i);
        const command = rawWakeMatch ? clean.slice(rawWakeMatch.index + rawWakeMatch[0].length).trim() : "";
        if (!command) {
          awaitingCommand = true;
          setState("listening", "Ouvindo comando", "Estou ouvindo. Diga seu comando agora.");
          return;
        }
        setTranscript(elements.userText, clean, false);
        awaitingCommand = false;
        processCommand(command, clean);
        return;
      }

      if (awaitingCommand) {
        setTranscript(elements.userText, clean, false);
        awaitingCommand = false;
        processCommand(clean, clean);
      }
    }

    function addToHistory(role, text) {
      conversationHistory.push({ role: role, parts: [{ text: text }] });
      while (conversationHistory.length > 6) conversationHistory.shift();
      updateMemoryCount();
    }

    function clearMemory() {
      conversationHistory.length = 0;
      updateMemoryCount();
    }

    function localResponse(command) {
      if (/\b(que horas sao|horas sao|me diga as horas|horario atual)\b/.test(command)) {
        return "Agora são " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) + ".";
      }
      if (/\b(que dia e hoje|qual e a data|data de hoje|dia de hoje)\b/.test(command)) {
        return "Hoje é " + new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + ".";
      }
      if (/\b(limpar memoria|apagar memoria|esquecer conversa|limpar conversa)\b/.test(command)) {
        clearMemory();
        return "Memória da conversa apagada.";
      }
      return null;
    }

    async function processCommand(command, originalTranscript) {
      const normalized = normalize(command);
      setTranscript(elements.userText, originalTranscript || command, false);
      if (/\b(?:pare|para|parar|silencio)\b/.test(normalized) && state === "speaking") {
        stopSpeaking();
        setState("idle", "Em repouso", "Fala interrompida.");
        return;
      }

      const quickAnswer = localResponse(normalized);
      if (quickAnswer !== null) {
        setTranscript(elements.assistantText, quickAnswer, false);
        speak(quickAnswer);
        return;
      }

      if (!apiKey) {
        setTranscript(elements.assistantText, "Configure sua chave da API Gemini nas configurações para habilitar respostas inteligentes.", false);
        openSettings();
        return;
      }
      setState("processing", "Processando", "Consultando o Gemini...");
      setTranscript(elements.assistantText, "Processando solicitação...", true);
      addToHistory("user", command);
      try {
        const answer = await requestGemini();
        setTranscript(elements.assistantText, answer, false);
        speak(answer);
      } catch (error) {
        conversationHistory.pop();
        updateMemoryCount();
        setTranscript(elements.assistantText, error.message || "Não foi possível concluir a solicitação.", false);
        setState("error", "Falha na conexão", "Verifique sua chave, conexão e permissões da API.");
      }
    }

    async function requestGemini() {
      if (!apiKey) throw new Error("Configure sua chave da API Gemini nas configurações.");
      const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(apiKey);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: conversationHistory.slice(-6),
          generationConfig: { temperature: 0.7, maxOutputTokens: 256 }
        })
      });
      let payload;
      try { payload = await response.json(); }
      catch (error) { throw new Error("A API Gemini retornou uma resposta inválida."); }
      if (!response.ok) {
        const detail = payload && payload.error && payload.error.message;
        throw new Error(detail || "Falha na API Gemini (HTTP " + response.status + ").");
      }
      const answer = payload && payload.candidates && payload.candidates[0] &&
        payload.candidates[0].content && payload.candidates[0].content.parts
          .map(function (part) { return part.text || ""; }).join("").trim();
      if (!answer) throw new Error("A API Gemini não retornou uma resposta de texto.");
      addToHistory("model", answer);
      return answer;
    }

    function openSettings() {
      elements.drawerBackdrop.classList.add("open");
      elements.drawerBackdrop.setAttribute("aria-hidden", "false");
      elements.keyMessage.textContent = "";
      window.setTimeout(function () { elements.apiKeyInput.focus(); }, 120);
    }
    function closeSettings() {
      elements.drawerBackdrop.classList.remove("open");
      elements.drawerBackdrop.setAttribute("aria-hidden", "true");
      document.getElementById("settingsButton").focus();
    }
    document.getElementById("settingsButton").addEventListener("click", openSettings);
    document.getElementById("closeSettings").addEventListener("click", closeSettings);
    elements.drawerBackdrop.addEventListener("click", function (event) {
      if (event.target === elements.drawerBackdrop) closeSettings();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && elements.drawerBackdrop.classList.contains("open")) closeSettings();
    });

    document.getElementById("saveKeyButton").addEventListener("click", function () {
      const value = elements.apiKeyInput.value.trim();
      if (!value) {
        elements.keyMessage.textContent = "Cole uma chave válida antes de salvar.";
        return;
      }
      try {
        window.localStorage.setItem(API_KEY_STORAGE, value);
        apiKey = value;
        updateApiStatus();
        elements.keyMessage.textContent = "Chave salva neste navegador.";
      } catch (error) {
        elements.keyMessage.textContent = "Não foi possível salvar. Verifique as permissões de armazenamento.";
      }
    });
    document.getElementById("clearKeyButton").addEventListener("click", function () {
      try {
        window.localStorage.removeItem(API_KEY_STORAGE);
        apiKey = "";
        elements.apiKeyInput.value = "";
        updateApiStatus();
        elements.keyMessage.textContent = "Chave removida deste navegador.";
      } catch (error) {
        elements.keyMessage.textContent = "Não foi possível remover a chave do armazenamento.";
      }
    });

    document.getElementById("coreButton").addEventListener("click", function () {
      stopSpeaking();
      if (muted) {
        setState("error", "Microfone mutado", "Desmute o microfone para ativar comandos por voz.");
        return;
      }
      if (!recognitionAvailable) {
        elements.commandInput.focus();
        setState("idle", "Entrada por texto", "Reconhecimento de voz indisponível. Digite seu comando abaixo.");
        return;
      }
      awaitingCommand = true;
      setState("listening", "Ouvindo comando", "Estou ouvindo. Diga seu comando agora.");
      startRecognition();
    });

    document.getElementById("commandForm").addEventListener("submit", function (event) {
      event.preventDefault();
      const command = elements.commandInput.value.trim();
      if (!command) return;
      stopSpeaking();
      awaitingCommand = false;
      elements.commandInput.value = "";
      processCommand(command, command);
    });

    if (typeof navigator.getBattery === "function") {
      navigator.getBattery().then(function (battery) {
        function updateBattery() {
          const percent = Math.round(battery.level * 100);
          elements.batteryText.textContent = percent + "%" + (battery.charging ? " · carregando" : "");
          elements.batteryLevel.style.width = percent + "%";
          elements.batteryLevel.style.color = percent <= 20 ? "var(--red)" : "var(--cyan)";
        }
        updateBattery();
        battery.addEventListener("levelchange", updateBattery);
        battery.addEventListener("chargingchange", updateBattery);
      }).catch(function () {
        elements.batteryText.textContent = "Indisponível";
      });
    }
