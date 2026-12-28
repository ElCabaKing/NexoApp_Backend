/**
 * Default invitation body. Email clients need tables and inline styles, and
 * many block images, so it must read well without the picture.
 */
export const INVITATION_HTML = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>Invitación a {{appName}}</title>
</head>
<body style="margin:0;padding:0;background:#eef0fb;">
<div style="display:none;max-height:0;overflow:hidden;">{{inviterName}} te guardó un lugar. Crea tu cuenta antes del {{expiresAt}}.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0fb;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;font-family:'Trebuchet MS',Verdana,Arial,sans-serif;color:#1b1730;">
<tr><td style="background:#2340d9;padding:20px 32px;color:#ffffff;font-size:24px;font-weight:bold;">{{appName}}</td></tr>
<tr><td align="center" style="background:#ffb8d4;font-size:22px;font-weight:bold;color:#1b1730;">
<img src="{{appUrl}}/email-goyo.png" width="560" alt="GOYO te está esperando" style="display:block;width:100%;height:auto;border:0;">
</td></tr>
<tr><td style="padding:32px 32px 8px;">
<h1 style="margin:0 0 14px;font-size:30px;line-height:1.15;">Ya tienes un lugar en el grupo</h1>
<p style="margin:0 0 24px;font-size:17px;line-height:1.55;">{{inviterName}} te invitó a {{appName}}, nuestro espacio privado. Elige tu nombre, crea tu contraseña y entra.</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#ffdf3d;border-radius:12px;">
<a href="{{inviteUrl}}" style="display:inline-block;padding:15px 30px;font-size:18px;font-weight:bold;color:#1b1730;text-decoration:none;">Crear mi cuenta</a>
</td></tr></table>
<p style="margin:24px 0 0;font-size:15px;line-height:1.55;color:#5b566e;">El enlace es solo para ti, funciona una vez y vence el {{expiresAt}}.</p>
</td></tr>
<tr><td style="padding:20px 32px 28px;font-size:13px;line-height:1.55;color:#5b566e;">
<p style="margin:0 0 12px;">¿El botón no funciona? Copia esta dirección en tu navegador:<br><a href="{{inviteUrl}}" style="color:#2340d9;word-break:break-all;">{{inviteUrl}}</a></p>
<p style="margin:0;">Si no esperabas esta invitación, ignora este mensaje. Al crear tu cuenta aceptas los <a href="{{appUrl}}/terms" style="color:#2340d9;">términos y condiciones</a>.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;

export const INVITATION_TEXT = `{{inviterName}} te invitó a {{appName}}, nuestro espacio privado.

Elige tu nombre y crea tu contraseña aquí:
{{inviteUrl}}

El enlace es solo para ti, funciona una vez y vence el {{expiresAt}}.
Si no esperabas esta invitación, ignora este mensaje.

Al crear tu cuenta aceptas los términos y condiciones: {{appUrl}}/terms
`;
