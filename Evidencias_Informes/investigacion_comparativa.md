# Investigación comparativa de algoritmos criptográficos

| Algoritmo | Tipo y función | Seguridad actual | Ventajas, límites y casos de uso |
|---|---|---|---|
| **RC4** | Cifrado simétrico de flujo; cifra | Inseguro y obsoleto | Sencillo y rápido en su época. Sesgos del flujo lo hacen vulnerable; solo analizar protocolos antiguos. |
| **RC5** | Cifrado simétrico de bloque; cifra | Diseño antiguo, no aconsejado para nuevos sistemas | Flexible en rondas, bloque y clave; requiere parámetros apropiados. Uso principalmente académico e histórico. |
| **RC6** | Cifrado simétrico de bloque; cifra | Sin adopción moderna amplia | Eficiente y flexible; menor estandarización y análisis que AES. Comparación académica. |
| **RSA** | Algoritmo asimétrico; cifra claves y firma con esquemas separados | Seguro con claves actuales y padding apropiado | Muy interoperable, pero lento. OAEP para cifrado y PSS para firmas; PKI e intercambio de claves. |
| **DSA** | Algoritmo asimétrico de firma; firma y verifica, no cifra | Legado, no recomendado para nuevos diseños | Sirve para autenticar firmas; depende de aleatoriedad segura. Desplazado por opciones modernas. |
| **MD5** | Función hash; resume, no cifra | Inseguro por colisiones | Rápido y aún visible en sistemas legados; no usar para seguridad, integridad adversarial ni contraseñas. |
| **SHA-256** | Hash SHA-2 de 256 bits; resumen e insumo de firmas | Seguro en usos criptográficos habituales | Estándar, interoperable; no cifra y no sustituye un hash de contraseñas. Integridad, HMAC y firmas. |
| **SHA-512** | Hash SHA-2 de 512 bits; resumen e insumo de firmas | Seguro en usos criptográficos habituales | Amplio margen y eficiente en máquinas de 64 bits; no cifra ni almacena contraseñas por sí solo. |

**Clasificación final:** RC4, RC5 y RC6 cifran datos; RSA puede cifrar o firmar según el esquema; DSA solo firma; MD5, SHA-256 y SHA-512 producen hashes. Las firmas no ocultan el mensaje: verifican autoría e integridad. RC4 y MD5 se incluyen únicamente con fines didácticos. Para nuevos sistemas usar cifrado autenticado moderno (por ejemplo, AES-GCM), firmas actuales y bcrypt/Argon2id para contraseñas.

**Referencias:** [RFC 7465 (RC4)](https://www.rfc-editor.org/rfc/rfc7465); [NIST FIPS 180-4 (SHA)](https://csrc.nist.gov/pubs/fips/180-4/upd1/final); [NIST FIPS 186-5 (firmas)](https://csrc.nist.gov/pubs/fips/186-5/final); [RFC 8017 (RSA)](https://www.rfc-editor.org/rfc/rfc8017).
