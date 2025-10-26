import { VM } from 'vm2';
import { spawn } from 'child_process';
import { writeFile, unlink } from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import os from 'os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export class CodeExecutionService {
  // Execute JavaScript code safely
  async executeJavaScript(code, timeout = 5000) {
    try {
      console.log('🔧 Executing JavaScript code...');
      
      // Capture console.log output
      let output = '';
      
      const vm = new VM({
        timeout,
        sandbox: {
          console: {
            log: (...args) => {
              const line = args.map(arg => 
                typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
              ).join(' ');
              output += line + '\n';
              return line;
            }
          }
        }
      });

      const result = vm.run(code);
      
      // If there's console.log output, use that. Otherwise use the return value
      const finalOutput = output.trim() || String(result);

      console.log('✅ JavaScript execution successful:', finalOutput);

      return {
        success: true,
        output: finalOutput,
        language: 'javascript'
      };
    } catch (error) {
      console.error('❌ JavaScript execution error:', error.message);
      return {
        success: false,
        error: error.message,
        language: 'javascript'
      };
    }
  }

  // Execute Python code safely
  async executePython(code, timeout = 5000) {
    return new Promise(async (resolve) => {
      // Use temp directory
      const tempDir = os.tmpdir();
      const tempFile = path.join(tempDir, `exec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}.py`);
      
      console.log('🔧 Executing Python code...');
      console.log('📁 Temp file:', tempFile);
      
      try {
        // Write code to temp file
        await writeFile(tempFile, code, 'utf-8');

        // Try different Python commands
        const pythonCommands = ['python3', 'python', 'py'];
        let pythonCmd = null;

        // Find which Python command works
        for (const cmd of pythonCommands) {
          try {
            const testProcess = spawn(cmd, ['--version']);
            await new Promise((res, rej) => {
              testProcess.on('close', (code) => {
                if (code === 0) {
                  pythonCmd = cmd;
                  res();
                } else {
                  rej();
                }
              });
              testProcess.on('error', () => rej());
            });
            if (pythonCmd) break;
          } catch (err) {
            continue;
          }
        }

        if (!pythonCmd) {
          await unlink(tempFile).catch(() => {});
          resolve({
            success: false,
            error: 'Python is not installed. Please install Python 3 to execute Python code.',
            language: 'python'
          });
          return;
        }

        console.log(`✅ Using Python command: ${pythonCmd}`);

        // Execute Python with timeout
        const python = spawn(pythonCmd, [tempFile]);
        let output = '';
        let errorOutput = '';

        const timer = setTimeout(() => {
          python.kill();
          resolve({
            success: false,
            error: 'Execution timeout (5 seconds)',
            language: 'python'
          });
        }, timeout);

        python.stdout.on('data', (data) => {
          output += data.toString();
        });

        python.stderr.on('data', (data) => {
          errorOutput += data.toString();
        });

        python.on('close', async (code) => {
          clearTimeout(timer);
          
          // Clean up temp file
          try {
            await unlink(tempFile);
            console.log('🗑️ Cleaned up temp file');
          } catch (err) {
            console.log('⚠️ Could not delete temp file');
          }

          if (code === 0) {
            console.log('✅ Python execution successful:', output.trim());
            resolve({
              success: true,
              output: output.trim() || '(No output)',
              language: 'python'
            });
          } else {
            console.error('❌ Python execution error:', errorOutput);
            resolve({
              success: false,
              error: errorOutput.trim() || output.trim() || 'Unknown error',
              language: 'python'
            });
          }
        });

        python.on('error', async (error) => {
          clearTimeout(timer);
          await unlink(tempFile).catch(() => {});
          
          console.error('❌ Python spawn error:', error.message);
          resolve({
            success: false,
            error: `Failed to execute Python: ${error.message}`,
            language: 'python'
          });
        });

      } catch (error) {
        console.error('❌ Python execution setup error:', error.message);
        try {
          await unlink(tempFile);
        } catch (err) {
          // Ignore
        }
        
        resolve({
          success: false,
          error: error.message,
          language: 'python'
        });
      }
    });
  }

  // Detect and execute code
  async execute(code, language) {
    language = language.toLowerCase();

    if (language === 'javascript' || language === 'js') {
      return await this.executeJavaScript(code);
    } else if (language === 'python' || language === 'py') {
      return await this.executePython(code);
    } else {
      return {
        success: false,
        error: `Unsupported language: ${language}. Supported: JavaScript, Python`,
        language
      };
    }
  }
}