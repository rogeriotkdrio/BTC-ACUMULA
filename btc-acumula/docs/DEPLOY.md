# Como rodar o app no navegador — BTC ACUMULA v4.0

O app é **100% cliente** (Next.js estático + dados no `localStorage` do dispositivo). Não há backend,
não há chaves de API, não há ordens. Toda cotação é buscada **pelo navegador do usuário** direto das
APIs públicas (Binance Spot e alternative.me), por isso funciona em qualquer hospedagem de arquivos
estáticos ou até abrindo de uma máquina local.

## 1. Preview ao vivo (esta sessão)
- Servidor de **produção** rodando na porta 3000 (preview da Arena).
- Todos os dados (BTCUSDT, BTCBRL, F&G real) são buscados pelo SEU navegador — no Brasil, sem bloqueio.
- Se a rede falhar, o app mostra cache rotulado "DESATUALIZADO" ou o Modo demonstração (sempre marcado "SIMULADO").

## 1b. Endereço permanente (GitHub Pages — automático)
**https://rogeriotkdrio.github.io/BTC-ACUMULA/**
Publicação automática: cada push na `main` dispara o workflow `deploy-pages` (build estático com
basePath `/BTC-ACUMULA` → Pages). Não há nada para configurar manualmente.

## 2. Rodar na sua máquina (2 comandos)
```bash
cd btc-acumula
npm install
npm run build && npm start        # http://localhost:3000
```
Requisitos: Node 20+. Sem variáveis de ambiente, sem banco, sem credenciais.

## 3. Publicar grátis na internet (Vercel, sem código extra)
1. Acesse vercel.com com sua conta GitHub e clique em **Add New → Project**.
2. Selecione o repositório `rogeriotkdrio/BTC-ACUMULA`.
3. Em **Root Directory**, informe `btc-acumula`. O preset **Next.js** é detectado automaticamente.
4. **Deploy** — em ~1 minuto o app fica disponível em `https://<projeto>.vercel.app`.
   (Netlify/Cloudflare Pages funcionam igual: root `btc-acumula`, build `npm run build`.)

Nada do app precisa mudar: não há segredos para configurar. Suas transações/reserva/metas ficam no
`localStorage` do SEU aparelho — nada sobe para servidor algum.

## 4. App Android (APK via Capacitor — já configurado no repo)
```bash
cd btc-acumula
npm run build
npx cap sync android
npx cap open android     # build APK no Android Studio
```

## 5. Usar no iPhone pelo navegador (Safari)
1. Abra o endereço do app (preview da sessão ou sua URL hospedada) no **Safari**.
2. Botão **Compartilhar** (quadrado com seta) → **"Adicionar à Tela de Início"** → **Adicionar**.
   O app passa a abrir em tela cheia, com ícone próprio — como um app nativo (o manifest já está configurado: standalone, portrait, pt-BR).
3. **Dados**: ficam no Safari/localStorage do aparelho. App instalado na Tela de Início = armazenamento mais durável; mesmo assim, use **Diagnóstico → Exportar backup** de vez em quando (Safari limpa dados de sites não usados por 7 dias; app instalado não sofre essa regra).
4. **Notificações**: no iOS só funcionam com o app instalado na Tela de Início (iOS 16.4+). Ative em Configurações → Notificações e aceite a permissão do iOS. Sem isso, o app funciona 100%, só sem avisos.
5. Fechar o Safari, reiniciar o iPhone — nada se perde; tudo fica no aparelho. Nada é enviado para servidores.

## 6. O que testar primeiro (roteiro de 2 minutos)
1. **Início**: card "Inteligência de mercado" + Resumo da estratégia (BUY/PARCIAL/TOPO com statuses).
2. **Mercado**: regime (BULL/TRANS/BEAR), gráfico com candles fechados, detalhes do motor ACUMULA-1.
3. **Acumulação**: planejamento mensal (aporte dinâmico é OPCIONAL e nasce desligado), reserva de oportunidade.
4. **Configurações**: tema, moeda, notificações locais, aporte dinâmico (leia a descrição honesta).

## 6. Limitações conhecidas (honestidade primeiro)
- Sem servidor: limpar dados do navegador apaga o histórico local — **exporte backups em Diagnóstico → "Backup e restauração"** (arquivo JSON ou copiar/colar; importação restaura tudo).
- O índice F&G real atualiza 1×/dia (alternative.me); cache de 1h no app.
- O app é informativo: nunca executa ordens, nunca pede credenciais, nunca usa alavancagem.
