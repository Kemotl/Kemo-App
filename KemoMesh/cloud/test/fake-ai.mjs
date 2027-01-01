// Stands in for the AI models when the app is tested on a virtual phone: node test/fake-ai.mjs 8790
import http from 'node:http';
const jpg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9lnN+gXz/2wBDARUXFx4aHjshITt8U0ZTfHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHz/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDPooor6AD/2Q=='; // 8 by 8 pixels
http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const { model, input } = JSON.parse(body);
  res.setHeader('content-type', 'application/json');
  if (model.includes('flux')) return res.end(JSON.stringify({ image: jpg }));
  if (model.includes('whisper')) return res.end(JSON.stringify({ text: ' hello from my voice ' }));
  const last = input.messages.findLast((m) => m.role === 'user').content;
  const text = typeof last === 'string' ? last : last[0].text;
  res.end(JSON.stringify({ choices: [{ message: text.startsWith('draw') ? { content: null, tool_calls: [{ function: { name: 'make_image', arguments: JSON.stringify({ prompt: text }) } }] } : { content: `**You said** ${text}` } }] }));
}).listen(Number(process.argv[2]));
