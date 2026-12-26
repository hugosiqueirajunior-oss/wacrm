import type { Metadata } from 'next';

// Página pública exigida pela Meta para publicar o app do WhatsApp.
const CONTACT_LABEL = 'Instagram @hugoalmeida_j';
const CONTACT_URL = 'https://www.instagram.com/hugoalmeida_j/';

export const metadata: Metadata = {
  title: 'Política de Privacidade',
  description:
    'Como a Hugo Almeida trata os dados de quem fala conosco pelo WhatsApp.',
  robots: { index: true, follow: true },
};

const SECTIONS: { title: string; paragraphs: string[] }[] = [
  {
    title: 'Quem somos',
    paragraphs: [
      'A Hugo Almeida é um ateliê de porcelana em Goiânia, Goiás. Hugo Almeida Siqueira Junior é o responsável pelos dados tratados neste atendimento.',
    ],
  },
  {
    title: 'Quais dados guardamos',
    paragraphs: [
      'Quando você nos escreve pelo WhatsApp, guardamos seu número de telefone, o nome do seu perfil, as mensagens e os arquivos que você envia e o histórico do atendimento. Se fizer um pedido, guardamos também os dados que você informar para produção, pagamento e entrega.',
      'Por segurança, não envie senhas ou números de cartão pela conversa.',
    ],
  },
  {
    title: 'Para que usamos',
    paragraphs: [
      'Usamos esses dados para responder às suas mensagens, preparar orçamentos, produzir e entregar encomendas e cumprir obrigações legais. Não vendemos seus dados.',
      'Parte das respostas pode ser escrita com apoio de inteligência artificial. Você pode pedir, a qualquer momento, para falar diretamente com uma pessoa.',
    ],
  },
  {
    title: 'Com quem compartilhamos',
    paragraphs: [
      'Os dados passam por empresas que fazem o atendimento funcionar: Meta (WhatsApp), Supabase (banco de dados), Netlify (hospedagem) e, quando a inteligência artificial estiver ativa, o fornecedor desse serviço. Algumas delas podem tratar dados fora do Brasil. Também podemos compartilhar dados com transportadoras, para a entrega, e com autoridades, quando a lei exigir.',
    ],
  },
  {
    title: 'Por quanto tempo',
    paragraphs: [
      'Guardamos os dados enquanto forem necessários para o atendimento, para a encomenda e para o cumprimento de obrigações legais. Depois disso, ou quando você pedir, nós os apagamos, salvo o que a lei mandar conservar.',
    ],
  },
  {
    title: 'Seus direitos e exclusão de dados',
    paragraphs: [
      'A Lei Geral de Proteção de Dados (Lei 13.709/2018) garante a você o direito de saber quais dados temos, corrigi-los, pedir uma cópia, retirar o consentimento e pedir a exclusão.',
      'Para isso, escreva "Meus dados" na própria conversa do WhatsApp ou envie uma mensagem direta para o Instagram indicado abaixo e informe o número de WhatsApp usado na conversa. Responderemos em até 15 dias.',
    ],
  },
];

export default function PrivacyPage() {
  return (
    <main lang="pt-BR" className="text-foreground mx-auto max-w-2xl px-6 py-12">
      <h1 className="text-3xl font-semibold">Política de Privacidade</h1>
      <p className="text-muted-foreground mt-2 text-sm">
        Hugo Almeida – atendimento pelo WhatsApp. Atualizada em 25 de dezembro
        de 2026.
      </p>
      {SECTIONS.map((section) => (
        <section key={section.title} className="mt-8">
          <h2 className="text-xl font-semibold">{section.title}</h2>
          {section.paragraphs.map((text) => (
            <p key={text} className="mt-3 leading-7">
              {text}
            </p>
          ))}
        </section>
      ))}
      <section className="mt-8">
        <h2 className="text-xl font-semibold">Contato</h2>
        <p className="mt-3 leading-7">
          <a className="underline" href={CONTACT_URL}>
            {CONTACT_LABEL}
          </a>
        </p>
      </section>
    </main>
  );
}
