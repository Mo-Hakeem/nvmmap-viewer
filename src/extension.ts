import * as vscode from 'vscode';
import { analyzeNvm } from './parser';
import { nvmHtml } from './webview';

class NvmProvider implements vscode.CustomReadonlyEditorProvider {
  public static readonly viewType = 'nvmmap.nvmView';

  public openCustomDocument(
    uri: vscode.Uri,
    _openContext: vscode.CustomDocumentOpenContext,
    _token: vscode.CancellationToken
  ): vscode.CustomDocument {
    return { uri, dispose: () => {} };
  }

  public async resolveCustomEditor(
    document: vscode.CustomDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken
  ): Promise<void> {
    webviewPanel.webview.options = { enableScripts: true };
    webviewPanel.title = `${document.uri.fsPath.split(/[\\/]/).pop()} (NvmMap)`;
    const bytes = await vscode.workspace.fs.readFile(document.uri);
    webviewPanel.webview.html = nvmHtml(analyzeNvm(new Uint8Array(bytes)));
  }
}

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(NvmProvider.viewType, new NvmProvider()),
    vscode.commands.registerCommand('nvmmap.openAnalyzer', async () => {
      const picked = await vscode.window.showOpenDialog({
        filters: { 'Binary dumps': ['bin'], 'All files': ['*'] },
        canSelectMany: false,
      });
      if (picked?.length) {
        await vscode.commands.executeCommand('vscode.openWith', picked[0], NvmProvider.viewType);
      }
    }),
  );
}

export function deactivate() {}
