"""RC5-32/12/16 educativo: bloques de 64 bits, 12 rondas, clave de 16 bytes.
No es una implementación auditada ni incluye autenticación: solo para clase.
"""

import struct
from pathlib import Path

MASK = 0xFFFFFFFF
P = 0xB7E15163
Q = 0x9E3779B9
ROUNDS = 12
KEY = b"clave-demo-16byt"


def rol(value, count):
    count &= 31
    value &= MASK
    return ((value << count) | (value >> ((32 - count) & 31))) & MASK


def ror(value, count):
    count &= 31
    value &= MASK
    return ((value >> count) | (value << ((32 - count) & 31))) & MASK


def expand_key(key):
    words = list(struct.unpack("<4I", key))
    subkeys = [(P + i * Q) & MASK for i in range(2 * (ROUNDS + 1))]
    a = b = i = j = 0
    for _ in range(3 * max(len(words), len(subkeys))):
        a = subkeys[i] = rol((subkeys[i] + a + b) & MASK, 3)
        b = words[j] = rol((words[j] + a + b) & MASK, a + b)
        i = (i + 1) % len(subkeys)
        j = (j + 1) % len(words)
    return subkeys


def encrypt_block(block, s):
    a, b = struct.unpack("<2I", block)
    a = (a + s[0]) & MASK
    b = (b + s[1]) & MASK
    for r in range(1, ROUNDS + 1):
        a = (rol(a ^ b, b) + s[2 * r]) & MASK
        b = (rol(b ^ a, a) + s[2 * r + 1]) & MASK
    return struct.pack("<2I", a, b)


def decrypt_block(block, s):
    a, b = struct.unpack("<2I", block)
    for r in range(ROUNDS, 0, -1):
        b = ror((b - s[2 * r + 1]) & MASK, a) ^ a
        a = ror((a - s[2 * r]) & MASK, b) ^ b
    b = (b - s[1]) & MASK
    a = (a - s[0]) & MASK
    return struct.pack("<2I", a, b)


def pad(data):
    amount = 8 - len(data) % 8
    return data + bytes([amount]) * amount


def unpad(data):
    amount = data[-1]
    if not 1 <= amount <= 8 or data[-amount:] != bytes([amount]) * amount:
        raise ValueError("Relleno inválido")
    return data[:-amount]


if __name__ == "__main__":
    out = Path(__file__).resolve().parent.parent / "Evidencias_Informes" / "resultados"
    out.mkdir(parents=True, exist_ok=True)
    source = out / "archivo_original.txt"
    encrypted_file = out / "archivo_cifrado.bin"
    recovered = out / "archivo_recuperado.txt"
    source.write_text("Archivo de ejemplo para la simulación educativa de RC5.\n", encoding="utf-8")
    schedule = expand_key(KEY)
    plain = source.read_bytes()
    padded = pad(plain)
    encrypted = b"".join(encrypt_block(padded[i:i + 8], schedule) for i in range(0, len(padded), 8))
    encrypted_file.write_bytes(encrypted)
    decrypted = b"".join(decrypt_block(encrypted[i:i + 8], schedule) for i in range(0, len(encrypted), 8))
    recovered.write_bytes(unpad(decrypted))
    print("Operaciones: XOR, suma módulo 2^32, rotación circular y expansión de clave.")
    print(f"Bloques: {len(encrypted) // 8}; archivo cifrado: {encrypted_file}")
    print(f"Original: {source.read_text(encoding='utf-8').strip()}")
    print(f"Recuperado coincide: {recovered.read_bytes() == plain}")
