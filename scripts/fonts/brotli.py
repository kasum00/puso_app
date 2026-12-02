"""Shim tối thiểu cho fontTools: nén/giải nén Brotli bằng zlib có sẵn của Node.js (không cài gói ngoài)."""
import subprocess
MODE_GENERIC, MODE_TEXT, MODE_FONT = 0, 1, 2
error = Exception
def _node(js, data):
    return subprocess.run(['node', '-e', js], input=data, capture_output=True, check=True).stdout
def decompress(data):
    return _node("const z=require('zlib');const c=[];process.stdin.on('data',d=>c.push(d)).on('end',()=>process.stdout.write(z.brotliDecompressSync(Buffer.concat(c))))", data)
def compress(data, mode=0, quality=11, lgwin=22, lgblock=0):
    js = ("const z=require('zlib');const c=[];process.stdin.on('data',d=>c.push(d)).on('end',()=>process.stdout.write(z.brotliCompressSync(Buffer.concat(c),{params:{[z.constants.BROTLI_PARAM_MODE]:%d,[z.constants.BROTLI_PARAM_QUALITY]:%d,[z.constants.BROTLI_PARAM_LGWIN]:%d}})))" % (mode, quality, lgwin))
    return _node(js, data)
