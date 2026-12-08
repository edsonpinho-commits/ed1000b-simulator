# ED-1000B Logic Lab Unit — Simulador Interativo

Simulador web fiel à bancada **ED-1000B Logic Lab Unit** com 3 protoboards interativas, chaves lógicas, displays de 7 segmentos, LEDs, gerador de clock, buzzer, voltímetro/amperímetro analógicos e os 6 CIs TTL do laboratório de Circuitos Digitais:

- **7400** — Quad 2-Input NAND
- **7404** — Hex Inverter (NOT)
- **7408** — Quad 2-Input AND
- **7432** — Quad 2-Input OR
- **7486** — Quad 2-Input XOR
- **7474** — Dual D Flip-Flop (borda de subida ↑, com PRE̅ e CLR̅ ativos em LOW)

## Recursos Principais

- **3 Protoboards reais (63 colunas × 10 linhas)** + **3 barramentos de alimentação (+ / −)** com destaque de continuidade ao passar o mouse.
- **Montagem da foto já pronta** no preset *Bancada do Lab (Foto)*, além de *XOR com 4 NANDs (7400)*, *Meio Somador*, *Contador Binário 2-Bits (7474 + 1Hz)* e *Bancada Limpa*.
- **5 Chaves Lógicas (HI/LO)** (teclas `1` a `5`), **Pulser com Debounce** (`Espaço`), **Botão Momentâneo NA**, **Clocks 1Hz / 10Hz / 100Hz**, **AC5V**, **Buzzer sonoro**, **Voltímetro DC** e **Amperímetro DC**.
- **2 Grupos de 4 LEDs (`D C B A`) + Display Duplo de 7 Segmentos (Hex/BCD)** com chave **COMMON MODE (`ANODE` / `CATHODE`)**.
- **Proteção didática de Curto-Circuito (`DC OVER LOAD` e CI Queimado)**: alimentação invertida ou saída em curto queima o CI (fica vermelho com fumaça e precisa ser trocado!).
- **Esquemático Lógico & Tabela Verdade automáticos**: extrai o diagrama de portas lógicas (padrão IEEE/ANSI) da protoboard, gera a tabela verdade + expressão booleana e exporta em **PNG**, **SVG** ou **Markdown**.
- **Ponta de Prova Lógica** em tempo real no rodapé + **Datasheet e Pinagem** interativos dos 6 CIs.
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

Roda `scripts/test-engine.ts`, que monta circuitos sem abrir a interface e confere o resultado: XOR com NANDs, meio somador, contador com 7474, latch S̅R̅ com 2 NANDs (SET / RESET / MANTER), inversor oscilando, tabela verdade em ANODE e CATHODE e um contador ripple de 8 bits.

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
