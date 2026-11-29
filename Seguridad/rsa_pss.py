"""Firma didáctica RSA-PSS con SHA-256 y comprobación de integridad."""

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa


if __name__ == "__main__":
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    message = b"Pedido ficticio aprobado para demostracion."
    signature = private_key.sign(
        message,
        padding.PSS(mgf=padding.MGF1(hashes.SHA256()), salt_length=padding.PSS.MAX_LENGTH),
        hashes.SHA256(),
    )
    print("Se crea un par RSA temporal de 2048 bits; la clave privada firma el hash SHA-256.")
    print("Firma digital generada con RSA-PSS y SHA-256.")
    public_key.verify(signature, message,
        padding.PSS(mgf=padding.MGF1(hashes.SHA256()), salt_length=padding.PSS.MAX_LENGTH), hashes.SHA256())
    print("Verificación mensaje original: válida")
    altered = message + b" (alterado)"
    try:
        public_key.verify(signature, altered,
            padding.PSS(mgf=padding.MGF1(hashes.SHA256()), salt_length=padding.PSS.MAX_LENGTH), hashes.SHA256())
        print("Verificación mensaje modificado: válida")
    except InvalidSignature:
        print("Verificación mensaje modificado: inválida; el contenido cambió después de firmarse.")
