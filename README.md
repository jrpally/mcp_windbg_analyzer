# windbg-copilot-agent

Analiza crash dumps de Windows con GitHub Copilot y WinDbg/CDB usando lenguaje natural.

---

## Requisitos

- **Node.js 20+**
- **Windows Debugging Tools** — instalar desde [Windows SDK](https://developer.microsoft.com/windows/downloads/windows-sdk/), seleccionar solo "Debugging Tools for Windows"
- **VS Code** con la extensión GitHub Copilot Chat
- **ripgrep** — `winget install BurntSushi.ripgrep.MSVC`

---

## Instalación

```powershell
git clone <repo-url> windbg-copilot-agent
cd windbg-copilot-agent
npm ci
npm run build
```

---

## Uso en VS Code (modo interactivo)

1. Abrir Copilot Chat en VS Code — el servidor MCP arranca automáticamente (configurado en `.vscode/mcp.json`)
2. Seleccionar el agente **WinDbg Debugger**
3. Escribir en lenguaje natural:

```
@WinDbg open C:\dumps\myapp_crash.dmp
@WinDbg why did it crash?
@WinDbg is there a deadlock?
@WinDbg show suspicious threads
@WinDbg check memory usage
@WinDbg map top stack frames to this repository
@WinDbg suggest the minimal fix
@WinDbg generate the full report
```

Ver [`samples/interactive-session-example.txt`](samples/interactive-session-example.txt) para un ejemplo completo.

---

## Uso desde línea de comandos (CI/CD)

### Modo heurístico (sin LLM)

```powershell
# Archivo individual
node dist/ci-analyze.js C:\dumps\crash.dmp

# Todos los .dmp de un directorio
node dist/ci-analyze.js C:\dumps\

# Glob — un nivel
node dist/ci-analyze.js "C:\dumps\*.dmp"

# Glob recursivo — todos los subdirectorios
node dist/ci-analyze.js "C:\dumps\**\*.dmp"

# Guardar reportes en un directorio de salida
node dist/ci-analyze.js "C:\dumps\*.dmp" --output output\reports

# Reporte Markdown
node dist/ci-analyze.js "C:\dumps\*.dmp" --output output\reports --format markdown

# Con correlación de código fuente
node dist/ci-analyze.js "C:\dumps\*.dmp" --repo C:\src\myapp --output output\reports

# Fallar el paso de CI si algún dump tiene excepción
node dist/ci-analyze.js "C:\dumps\*.dmp" --exit-on-crash
```

### Modo agente con GitHub Copilot (recomendado)

Con `--ai` el agente usa **GitHub Copilot vía GitHub Models** para analizar el dump de forma iterativa: el modelo decide qué comandos WinDbg ejecutar, lee los resultados y genera el diagnóstico final.

**En GitHub Actions** el token `GITHUB_TOKEN` ya está disponible — no hace falta ninguna API key adicional:

```yaml
- name: Analizar crash dumps con Copilot
  env:
    GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
  run: |
    # Analiza todos los .dmp del directorio de artefactos
    node dist/ci-analyze.js "artifacts/**/*.dmp" --ai --format markdown --output reports/ --exit-on-crash
```

**En local o en otro CI:**

```powershell
# GitHub Models con GITHUB_TOKEN (recomendado)
$env:GITHUB_TOKEN = "ghp_..."
node dist/ci-analyze.js "C:\dumps\*.dmp" --ai --format markdown --output reports\

# OpenAI directamente
$env:OPENAI_API_KEY = "sk-..."
$env:OPENAI_MODEL   = "gpt-4o"          # opcional, gpt-4o por defecto
node dist/ci-analyze.js "C:\dumps\*.dmp" --ai --format markdown --output reports\

# Azure OpenAI
$env:AZURE_OPENAI_API_KEY    = "..."
$env:AZURE_OPENAI_ENDPOINT   = "https://mi-instancia.openai.azure.com"
$env:AZURE_OPENAI_DEPLOYMENT = "gpt-4o"
node dist/ci-analyze.js "C:\dumps\*.dmp" --ai --format markdown --output reports\
```

**Opciones adicionales para el modo `--ai`:**

| Opción | Descripción | Por defecto |
|---|---|---|
| `--output <dir>` | Directorio donde se escriben los reportes (uno por dump) | stdout |
| `--format markdown` | Genera `.md` en lugar de `.json` | json |
| `--max-calls <n>` | Máximo de comandos WinDbg que puede ejecutar el modelo | `12` |
| `--exit-on-crash` | Salir con código 1 si algún dump tiene excepción | no |

**Variable de entorno opcional (símbolo de debug):**

```powershell
$env:WINDBG_SYMBOL_PATH = "srv*C:\Symbols*https://msdl.microsoft.com/download/symbols"
```

### Prioridad de configuración LLM

El cliente resuelve el proveedor en este orden:

1. `GITHUB_TOKEN` → **GitHub Models** (`gpt-4.1` por defecto, incluido en GitHub Actions)
2. `AZURE_OPENAI_*` → Azure OpenAI
3. `OPENAI_API_KEY` → OpenAI

---

## GitHub Actions

Tres workflows incluidos:

| Workflow | Cuándo se ejecuta |
|---|---|
| `build.yml` | En cada push / PR |
| `test.yml` | En cada push / PR |
| `dump-analysis.yml` | Cuando los tests fallan o manualmente |

El workflow `dump-analysis.yml` descarga los `.dmp` del artefacto `crash-dumps`, los analiza con el agente AI usando `GITHUB_TOKEN` (sin coste adicional) y publica los reportes como comentario en el PR o como Issue en `main`.

Ejemplo completo de integración en tu workflow de tests:

```yaml
- name: Run tests
  run: dotnet test
  continue-on-error: true

- name: Upload crash dumps
  if: failure()
  uses: actions/upload-artifact@v4
  with:
    name: crash-dumps
    path: "**/*.dmp"

- name: Analyse crash dumps with Copilot
  if: failure()
  env:
    GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
    WINDBG_SYMBOL_PATH: "srv*C:\\Symbols*https://msdl.microsoft.com/download/symbols"
  run: |
    node dist/ci-analyze.js "crash-dumps/**/*.dmp" --ai --format markdown --output reports/ --exit-on-crash
```

---

## Herramientas MCP disponibles

| Herramienta | Qué hace |
|---|---|
| `open_dump` | Abre un `.dmp`; devuelve `session_id` |
| `run_command` | Ejecuta un comando WinDbg seguro |
| `ask_dump` | Pregunta en lenguaje natural → comandos → evidencia |
| `get_threads` | Todos los hilos con sus call stacks |
| `get_exception` | Código de excepción, tipo, hilo, frame |
| `analyze_deadlock` | Detecta deadlocks y contención de locks |
| `map_stack_to_repo` | Mapea frames al código fuente del repo |
| `generate_report` | Reporte completo `DumpReport` en JSON |

Todos los comandos WinDbg pasan por un validador. Solo se permiten comandos de lectura (`!analyze`, `kb`, `!syncblk`, etc.). Comandos como `g`, `p`, `.kill` están siempre bloqueados.

---

## Comandos de desarrollo

```powershell
npm run build   # Compilar TypeScript
npm start       # Iniciar servidor MCP
npm run dev     # Modo desarrollo (sin compilar)
npm test        # Ejecutar tests



