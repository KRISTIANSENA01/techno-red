"""Demostración didáctica de RC4. RC4 es inseguro: no usar en producción."""


def rc4(data: bytes, key: bytes) -> bytes:
    if not key:
        raise ValueError("La clave no puede estar vacía")
    state = list(range(256))
    j = 0
    # KSA: mezcla el estado con la clave.
    for i in range(256):
        j = (j + state[i] + key[i % len(key)]) % 256
        state[i], state[j] = state[j], state[i]
    # PRGA: genera bytes de flujo; XOR cifra y descifra.
    i = j = 0
    output = bytearray()
    for value in data:
        i = (i + 1) % 256
        j = (j + state[i]) % 256
        state[i], state[j] = state[j], state[i]
        stream_byte = state[(state[i] + state[j]) % 256]
        output.append(value ^ stream_byte)
    return bytes(output)


if __name__ == "__main__":
    key = b"clave-demo"
    message = "Mensaje ficticio para aprender; nunca usar RC4 en producción.".encode()
    encrypted = rc4(message, key)
    decrypted = rc4(encrypted, key)
    print("Mensaje:       ", message.decode())
    print("Clave didáctica:", key.decode())
    print("Cifrado (hex): ", encrypted.hex())
    print("Descifrado:    ", decrypted.decode())
    print("Recuperado:    ", decrypted == message)
