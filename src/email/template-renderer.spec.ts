import { INVITATION_TEMPLATE } from './template-definitions.js';
import { renderTemplate, validateTemplate } from './template-renderer.js';

const values = {
  inviteUrl: 'https://app.test/invite#token=a&b',
  appName: 'Nexo',
  inviterName: '<b>"Eve" & \'co\'</b>',
  expiresAt: 'tomorrow',
};

describe('renderTemplate', () => {
  it('escapes values in html but not in text', () => {
    const out = renderTemplate(
      {
        subject: 'Hi {{ appName }}',
        html: '<a href="{{inviteUrl}}">{{inviterName}}</a>',
        text: '{{inviterName}} {{inviteUrl}}',
      },
      values,
    );
    expect(out.subject).toBe('Hi Nexo');
    expect(out.html).toBe(
      '<a href="https://app.test/invite#token=a&amp;b">&lt;b&gt;&quot;Eve&quot; &amp; &#39;co&#39;&lt;/b&gt;</a>',
    );
    expect(out.text).toBe(`${values.inviterName} ${values.inviteUrl}`);
  });

  it('strips line breaks from the subject, including those from values', () => {
    const out = renderTemplate(
      { subject: 'a\r\nBcc: x {{inviterName}}', html: '', text: '' },
      { ...values, inviterName: 'y\nz' },
    );
    expect(out.subject).toBe('a Bcc: x y z');
  });

  it('does not expand placeholders that come from a value', () => {
    const out = renderTemplate(
      { subject: '', html: '', text: '{{appName}}' },
      { ...values, appName: '{{inviteUrl}}' },
    );
    expect(out.text).toBe('{{inviteUrl}}');
  });
});

describe('validateTemplate', () => {
  const valid = { subject: 's', html: '{{inviteUrl}}', text: '{{ inviteUrl }}' };

  it('accepts a valid template and the default one', () => {
    expect(validateTemplate(INVITATION_TEMPLATE, valid)).toEqual([]);
    expect(validateTemplate(INVITATION_TEMPLATE, INVITATION_TEMPLATE.defaults)).toEqual([]);
  });

  it('requires inviteUrl in both bodies', () => {
    const errors = validateTemplate(INVITATION_TEMPLATE, {
      subject: '{{inviteUrl}}',
      html: '',
      text: '',
    });
    expect(errors).toEqual(['html must contain {{inviteUrl}}', 'text must contain {{inviteUrl}}']);
  });

  it.each(['{{nope}}', '{{invite-url}}', '{{constructor}}'])('rejects %s', (placeholder) => {
    const errors = validateTemplate(INVITATION_TEMPLATE, { ...valid, subject: placeholder });
    expect(errors).toEqual([`subject uses an unknown placeholder: ${placeholder}`]);
  });
});
