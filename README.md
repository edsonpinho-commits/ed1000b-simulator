# ED-1000B Logic Lab Unit — Simulador Interativo

Simulador web fiel à bancada **ED-1000B Logic Lab Unit** com 3 protoboards interativas, chaves lógicas, displays de 7 segmentos, LEDs, gerador de clock, buzzer, voltímetro/amperímetro analógicos e os 7 CIs TTL do laboratório de Circuitos Digitais:

- **7400** — Quad 2-Input NAND
- **7404** — Hex Inverter (NOT)
- **7408** — Quad 2-Input AND
- **7432** — Quad 2-Input OR
- **7486** — Quad 2-Input XOR
- **7474** — Dual D Flip-Flop (borda de subida ↑, com PRE̅ e CLR̅ ativos em LOW)
- **7490** — Contador de Década ÷2 e ÷5 (borda de descida ↓, R0 zera, R9 força 9; **VCC no pino 5 e GND no pino 10**)

## Recursos Principais

- **3 Protoboards reais (63 colunas × 10 linhas)** + **3 barramentos de alimentação (+ / −)** com destaque de continuidade ao passar o mouse.
- **Montagem da foto já pronta** no preset *Bancada do Lab (Foto)*, além de *XOR com 4 NANDs (7400)*, *Meio Somador*, *Contador Binário 2-Bits (7474 + 1Hz)*, *Contador de Década (7490 + 1Hz)* e *Bancada Limpa*.
- **5 Chaves Lógicas (HI/LO)** (teclas `1` a `5`), **Pulser com Debounce** (`Espaço`), **Botão Momentâneo NA**, **Clocks 1Hz / 10Hz / 100Hz**, **AC5V**, **Buzzer sonoro**, **Voltímetro DC** e **Amperímetro DC**.
- **2 Grupos de 4 LEDs (`D C B A`) + Display Duplo de 7 Segmentos (Hex/BCD)** com chave **COMMON MODE (`ANODE` / `CATHODE`)**.
- **Proteção didática de Curto-Circuito (`DC OVER LOAD` e CI Queimado)**: alimentação invertida ou saída em curto queima o CI (fica vermelho com fumaça e precisa ser trocado!).
- **Esquemático Lógico & Tabela Verdade automáticos**: extrai o diagrama de portas lógicas (padrão IEEE/ANSI) da protoboard, gera a tabela verdade + expressão booleana e a **soma de produtos mínima** (o mesmo resultado do mapa de Karnaugh, via Quine-McCluskey) e exporta em **PNG**, **SVG** ou **Markdown**.
- **Analisador lógico (diagrama de tempo)**: grava clock, chaves, LEDs e qualquer pino de CI; eixo em segundos ou por evento; exporta **SVG** para o relatório.
- **Clock passo a passo**: com o clock pausado, cada clique em *Borda* (ou a tecla `N`) gera uma borda de subida ou descida.
- **Latches feitos com portas** (ex.: S̅R̅ com 2 NANDs) guardam estado; o simulador avisa quando o circuito **oscila** ou tem **condição de corrida**.
- **Tensões de 74LS no voltímetro**: saída HIGH ≈ 3,4 V, LOW ≈ 0,2 V, entrada solta ≈ 1,5 V; o potenciômetro vira HIGH por volta de 1,3 V, como numa entrada TTL real.
- **Opção "7474 liga em estado aleatório"**, como o CI real (por isso se dá CLEAR antes de usar).
- **Ponta de Prova Lógica** em tempo real no rodapé + **Datasheet e Pinagem** interativos dos 7 CIs.
- **Exportar/Importar JSON** para salvar montagens das aulas práticas.

## Rodando localmente

```bash
npm install
npm run dev
```

## Testes do motor de simulação

```bash
npm test
```

Roda `scripts/test-engine.ts`, que monta circuitos sem abrir a interface e confere o resultado: XOR com NANDs, meio somador, contador com 7474, latch S̅R̅ com 2 NANDs (SET / RESET / MANTER), osciladores, condição de corrida, tabela verdade em ANODE e CATHODE, contador ripple de 8 bits, o 7490 (contagem BCD, resets R0/R9, alimentação nos pinos 5 e 10), resets assíncronos realimentados, tensões do voltímetro, estado do 7474 ao ligar e a simplificação das expressões. O workflow do GitHub Pages roda esses testes antes do build: se algum falhar, o site não é publicado.

## Publicando grátis no GitHub Pages

O projeto já vem configurado com `base: './'` no `vite.config.ts` e workflow pronto em `.github/workflows/deploy.yml`:

1. Crie um repositório no GitHub (ex: `ed1000b-simulator`).
2. Suba os arquivos para a branch `main`:
   ```bash
   git init
   git add .
   git commit -m "Simulador ED-1000B Logic Lab Unit"
   git branch -M main
   git remote add origin https://github.com/SEU_USUARIO/ed1000b-simulator.git
   git push -u origin main
   ```
3. No GitHub, vá em **Settings → Pages → Build and deployment → Source** e selecione **GitHub Actions**.
4. Aguarde ~1 minuto e seu simulador estará online em `https://SEU_USUARIO.github.io/ed1000b-simulator/`!
