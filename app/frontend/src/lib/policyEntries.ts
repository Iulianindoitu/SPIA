/** `- id: rule` lines of the rule files, and the tools: what can be opened in the editor. */
export function policyEntries(files: { name: string; content: string }[]) {
  return files.flatMap((f) => {
    const id = f.name.endsWith('tools.yaml') ? /^\s*- name:\s*([\w.-]+)/ : /^\s*- id:\s*([\w.-]+)/
    return f.content.split('\n').flatMap((line, i) => {
      const name = id.exec(line)?.[1]
      return name ? [{ name, file: f.name, line: i + 1 }] : []
    })
  })
}
