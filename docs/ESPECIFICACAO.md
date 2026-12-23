# BDOLine - BDO digital (Consórcio Aparecida Limpa, Aparecida de Goiânia)

Troca o papel "Boletim Diário de Operação" + "Ficha Controle de Saída de Veículos e Inspeção de Frota" (Form. Col. 01) por um app web que o motorista usa no celular.

## 1. Perfis
- **Motorista**: vê e preenche só os próprios BDOs. Login por matrícula + PIN criado no primeiro acesso; o Tráfego libera o primeiro acesso e redefine o PIN.
- **Tráfego**: acompanha todos os BDOs, corrige com motivo, aprova/reprova, exporta.

## 2. Regras gerais
- PWA para celular: botões grandes, uma etapa por tela, pouca digitação.
- Funciona sem internet: salva no aparelho e sincroniza depois, sem duplicar (id gerado no aparelho).
- Só dados reais. API falhou: mostrar "sem dado", nunca inventar valor.
- Todo campo automático guarda: valor do rastreio, valor informado pelo motorista, origem e horário do registro. Um nunca apaga o outro.
- BDO enviado não é editado pelo motorista. Correção do Tráfego guarda valor antigo, novo, autor e motivo.
- Turno pode virar a meia-noite: usar data+hora completas. Fuso America/Sao_Paulo.

## 3. Campos do BDO
**Cabeçalho**: ativo fixo (prefixo), placa, roteiro (ex.: 02D16), data, turno (manhã/tarde/noite).
**Equipe**: motorista, até 4 coletores, fiscal. Alteração de equipe: quem entrou, no lugar de quem, horário e km.
**Saída da garagem**: horário, km, horímetro.
**Viagens (1 a 6)**, cada uma com:
- Setor: hora e km da chegada, hora e km da saída.
- Aterro: hora e km da chegada, hora e km da saída.
- Ticket de pesagem (seção 5).
**Almoço**: início e término.
**Chegada na garagem**: horário, km, horímetro.
**Conclusão**: serviço concluído? sim/não; se não, justificativa obrigatória.
**Avaliação (Tráfego)**: coleta e transporte aprovado/reprovado + roteiro; disposição dos resíduos aprovado/reprovado + roteiro.
**Assinaturas**: motorista e tráfego, na tela.

## 4. Inspeção (na saída e de novo na chegada)
- Quantidades: vassouras, pás, enxadas, garfos.
- Cabine/carroceria: limpa? danificada? + observações.
- OK sim/não: lanternas e faróis, lanternas auxiliares, setas e pisca-alerta, lanternas stop (freios), água do radiador, óleo do motor, extintor, triângulo, rádio de comunicação, caixa de chorume limpa.
- Pneu careca? Pneu avariado? Se sim, posição.
- Abastecido? Lavado?
- Problema mecânico (uma vez por BDO): direção, freios, hidráulico, outro + descrição. "Velocímetro funcionando?" fica na lista de itens OK, pois no papel está no meio de perguntas de problema e a resposta "não" confunde.
- Nada vem pré-marcado. Item com defeito pede foto ou observação e avisa o Tráfego na hora. O app avisa, não impede a saída.

## 5. Ticket de pesagem do aterro (um por viagem)
Campos: nº do ticket (único), placa, motorista, operador, produto (ex.: RSD), rota, fornecedor, cliente, tipo de carga, peso entrada, peso saída, peso líquido, data/hora de entrada e de saída, foto do ticket (obrigatória).
O motorista fotografa e digita nº, pesos e horários. Sem OCR na primeira versão.
Conferências (alertam o Tráfego, não bloqueiam):
- entrada - saída = líquido;
- placa, rota e data iguais às do BDO;
- nº de ticket repetido;
- horário do ticket x horário no aterro pelo rastreio, diferença acima de 15 min.

## 6. Rastreio
Reaproveitar a integração, os polígonos de base/aterro e a relação prefixo -> placa do projeto C:\Projetos\Soltura (somente leitura: não alterar aquele projeto).
- Sugerir: saída e chegada na garagem, chegada e saída do aterro.
- Setor: usar os polígonos das rotas de C:\Projetos\RotaAoVivoPV, se existirem lá; senão, o motorista informa.
- Km e horímetro: só usar se a API entregar de verdade; senão, o motorista informa.
- O motorista confirma ou corrige o que foi sugerido.
- Validar: km e horários sempre crescentes; alertar diferença grande entre motorista e rastreio.

## 7. Colaboradores: API de Funcionários da Sistemma (substitui o PontoMais)
- GET em FUNCIONARIOS_API_URL, cabeçalho `Authorization: Bearer <FUNCIONARIOS_API_TOKEN>`. Chaves em env/.env, só no backend: nunca no front, em log ou no chat.
- Enviar sempre `competencia=AAAA-MM-01` do mês atual (fuso de Brasília). Sem o parâmetro vêm também os demitidos.
- Resposta única, sem paginação: `success`, `total_funcionarios`, `dados[]` com EMPRESA, ORGANOGRAMA, NOME, DESCRICAO_CARGO.
- A API NÃO traz matrícula, id, turno nem equipe. Não inventar.
- Filial: filtrar pelo ORGANOGRAMA de Aparecida. O valor exato ainda não foi confirmado: listar os existentes com a contagem antes de fixar.
- Matrícula: o Tráfego digita ao liberar o primeiro acesso do motorista. Única por pessoa. A sincronização nunca apaga matrícula nem PIN.
- Identificação interna: id próprio, casado por EMPRESA + NOME normalizado. Homônimos na mesma empresa: não juntar, avisar o Tráfego. Se a API passar a enviar MATRICULA, usar como chave.
- Sincronizar 1x por dia + botão "Atualizar". Quem sumir da lista vira inativo, sem apagar histórico. Resposta com erro, vazia ou com total diferente do número de itens: não mudar ninguém.
- Guardar só: nome, cargo, organograma, empresa, matrícula, ativo (LGPD).
- Motorista, coletor e fiscal são escolhidos dessa lista, sem digitar nome.

## 8. Painel do Tráfego
- Lista do dia: em rota, no aterro, finalizado, com alerta, sem BDO.
- BDO completo com viagens, fotos e diferenças motorista x rastreio.
- Calculados: km total, horas de horímetro, tempo no setor, tempo no aterro, toneladas por viagem, rota e dia.
- Exportar PDF no mesmo layout do papel (frente e verso) e Excel.

## 9. Caso de teste (BDO e ticket reais, transcritos do papel)
Ativo 17, placa SDK8H37, rota 02D16, 19/12/2026, manhã.
Garagem 07:07, km 83232, horímetro 10154. Setor 08:57 km 83244 até 13:43 km 83287. Aterro 14:08 km 83299 até 14:41 km 83304. Garagem 15:43, km 83323, horímetro 10161.
Ticket 417158: 19.290 - 11.050 = 8.240 kg, 14:14 às 14:41, produto RSD.
Esperado: 91 km, 7 h de horímetro, 1 viagem, 8,24 t.

## 10. Fases (parar no fim de cada uma e esperar aprovação)
1. Base, colaboradores, login, BDO, inspeção e ticket. Local. (feita)
2. Fluxo automático pelo rastreio: garagem, rota, aterro, viagens, ticket e próximo destino (seção 11).
3. Checklist 3D e visual novo do app do motorista (seção 15).
   3B. Telas simples da viagem (seção 16).
   3C. Caminho até a rota e trajetória completa dentro dela (seções 12A e 12B). Vem antes da fase 4.
4. Mapa da rota com o que falta coletar, somando todos os caminhões (seção 12).
5. Navegação com voz (seção 13).
6. Painel do Tráfego, PDF e Excel.
7. Produção, só com aprovação.

## 11. Fluxo automático do motorista
**Fluxo oficial, definido pelo Tráfego (vale sobre qualquer outra regra desta especificação):**
1. **Na base:** motorista entra com nome ou matrícula, informa os coletores (nome ou matrícula) e a rota da 1ª viagem.
2. **Saída da base:** hora automática.
3. **Rota:** hora de chegada e hora de saída automáticas.
4. **Aterro, se for:** hora de entrada e de saída automáticas. Ao sair, entrega os pesos e a foto do ticket.
5. **Depois do aterro:** "Voltar para a mesma rota", "Outra rota (apoio)" ou "Base". Voltar para rota abre a viagem seguinte, com hora de entrada e de saída próprias. Repete até 6 viagens.
6. **Volta para a base:** hora automática e fechamento.

- Entrar por nome: escolher o próprio nome na lista e digitar o PIN. O PIN continua obrigatório nos dois casos.
- Ir ao aterro não é obrigatório: se sair da rota e for direto para outra rota ou para a base, registrar sem ticket e sem alerta de ticket.
- A viagem termina na saída do aterro. Se trabalhar em mais de uma rota antes do aterro (18/12: 13AD e depois 12AD), a mesma viagem guarda todas, cada uma com a sua entrada e saída, na ordem.
- O ticket abre ao entrar no aterro e é cobrado até a saída, porque o peso de saída só existe no fim.

1. Entra com matrícula + PIN, escolhe a placa e a rota. Se o Tráfego já tiver programado, só confirma. Faz a inspeção de saída.
2. Saída da garagem, chegada e saída da rota, entrada e saída do aterro, chegada na garagem: tudo pelo rastreio, sem o motorista apertar nada.
3. Entrada no aterro confirmada: abrir sozinho a tela do ticket da viagem atual, com som e vibração. Pesos e foto obrigatórios. O app não impede o caminhão de sair: se sair sem ticket, insistir com alarme e avisar o Tráfego na hora.
4. Saída do aterro fecha a viagem e pergunta o destino em 3 botões grandes: **Outra rota**, **Apoio em rota** (mostra as rotas com caminhão agora) ou **Base**. Destino programado pelo Tráfego vem sugerido.
5. Outra rota ou apoio abre a próxima viagem (até 6). Apoio guarda a rota e a placa apoiada.
6. O rastreio confere o destino: se o caminhão trabalhar em rota diferente da informada, avisar motorista e Tráfego. Só passar por dentro de outra rota não conta.
7. Chegada na base: fecha a última viagem, pede km, horímetro, inspeção de chegada e assinatura.
- Fonte oficial dos horários do BDO: rastreador do caminhão. O pulso vem a cada ~10 s em movimento (medido na SDK8H37 em 18 e 19/12). A confirmação de entrada no aterro leva 3 min.
- O GPS do celular só antecipa a tela e o aviso; não substitui o horário oficial. Guardar a origem de cada horário.
- Cercas: usar as 3 da tabela `cercas` de C:\Projetos\Soltura\backend (ATERRO, BASE, Base compactadores) e a regra de `jornada.js`.
- Rotas: `C:\Projetos\RotaAoVivoPV\data\mapa-coleta-aparecida.gpkg` (códigos como 02AD, 25BD, 69AN, DF01). O resto daquela pasta está configurado para Porto Velho: não usar como referência de Aparecida.
- Código de rota do ticket (ex.: 02D16) não existe no mapa. Guardar os dois; a equivalência será definida pelo Tráfego. Não adivinhar. Em 19/12/2026 a SDK8H37, com ticket 02D16, trabalhou na 33BD das 08:50 às 13:48.
- Cada viagem tem a sua própria rota (código do mapa). Uma rota pode ter vários polígonos com o mesmo código (DF01 a DF09): usar todos.
- Trabalhar na rota: 10 min ou mais e 1 km ou mais dentro dela. Menos que isso é passagem e não gera horário nem aviso.
- Chegada na garagem: a última entrada na base antes da próxima saída para rota ou aterro. Passar pela base, abastecer ou lavar e sair não encerra o turno enquanto o BDO não for fechado.
- Turno da noite: buscar pulsos até o fim do turno no dia seguinte.
- Km: a API envia o hodômetro do rastreador em metros, com passo de 1 km. O número não é igual ao do painel, mas a diferença rodada bate: em 19/12 foram 93 km no rastreador e 91 no papel. O motorista informa só o km do painel na saída da garagem; os demais são calculados (painel da saída + km rodado no rastreador), marcados como calculados, e ele pode corrigir.
- Horímetro: a API não envia. O motorista informa na saída e na chegada.
- Com o caminhão em movimento, bloquear digitação e mostrar só o essencial.

## 12. Mapa do que falta na rota
- Verde: já feito. Destaque forte: falta fazer. Só dentro da rota escolhida.
- Conta a união de todos os caminhões que passaram na rota, não só o do motorista.
- Reaproveitar o cálculo do Rota ao Vivo em produção, que já devolve `trechos_faltando`, só por leitura. Não criar outra regra de percentual.
- Mostrar a hora da última atualização. Sem dado recente: avisar, nunca pintar como feito.
- Mapa e rota do dia guardados no aparelho para uso sem internet.

- Fonte: `POST /api/auth/login` (login e senha; devolve o cookie `rav_sessao`, 12 h) e `GET /api/ao-vivo/rota?data=AAAA-MM-DD&turno=diurno|noturno&rota=33BD` em ROTA_AO_VIVO_URL. Só o backend chama. Manhã e tarde = diurno; noite = noturno.
- A resposta traz `poligono`, `vias` (cada trecho com `status`: `percorrida`, `inferida` ou `nao`), `percentual`, `km_vias` e `caminhoes`.
- Cores: percorrida = verde; inferida = verde claro, com a legenda "provável"; nao = laranja forte, "falta fazer". Percentual: usar o que vem pronto, sem recalcular.
- Guardar por 60 s no backend, para vários motoristas não repetirem a consulta. Falhou: mostrar o último mapa com o horário, nunca marcar como feito.
- Posição do caminhão nesta fase: rastreador. GPS do celular só na fase de navegação (exige HTTPS).

## 12A. Caminho até a rota
- Nas etapas "Indo para a rota", "Indo para o aterro" e "Voltando para a base": mapa com a linha do caminhão até o destino, distância e hora prevista de chegada. Vale também para apoio e 2ª viagem.
- Na garagem, com a rota escolhida, o caminho já aparece, saindo da base.
- Origem: última posição do rastreador (~10 s mais o atraso da API). Destino da rota: ponto de início definido em `backend/geo/inicio-rotas.json`; sem ele, um ponto dentro do polígono, com o aviso "ponto aproximado". Aterro e base: as cercas.
- Cálculo: openrouteservice, perfil `driving-hgv`, só pelo backend (`POST {ORS_URL}/v2/directions/driving-hgv/geojson`, chave no cabeçalho Authorization). As restrições vêm do mapa aberto e podem estar incompletas: não prometer que a via comporta o caminhão.
- Guardar o caminho calculado. Recalcular só se o caminhão sair mais de 150 m da linha, e no máximo uma vez por minuto por caminhão.
- Botão "Abrir no Waze" com o mesmo destino, para ter voz até a fase 5. O Waze não considera tamanho nem peso do caminhão.
- Sem chave, sem internet ou API fora: último caminho guardado com o horário, ou só o botão do Waze. Nunca desenhar linha reta como se fosse caminho.

## 12B. Trajetória dentro da rota
- Já calculada em `backend/geo/trajetorias/{codigo}-{parte}.json`, a partir das vias oficiais (camada "Vias Coleta Limpa RV01"). Não recalcular no app. Gerador: `docs/trajetoria/*.py`. Visual de referência: `docs/trajetoria/trajetoria-dentro-da-rota.html`.
- `passos` em ordem: `n` rua, `c` 1 = coleta e 0 = só passagem, `m` metros, `s` 0 = sentido da via não cadastrado (tratada como mão dupla), `p` pontos [lat, lon] no sentido de andar. `fora`: vias que não ligam na malha; mostrar tracejadas, com o aviso "conferir". Código com mais de uma parte (ex.: DF05): o motorista escolhe a área.
- Na etapa "Na rota": próxima curva com o nome da rua, linha do caminho à frente, o que falta em laranja, o feito em verde, percentual e km que faltam.
- Avanço: um passo é feito quando o caminhão percorre 60% ou mais da rua, a até 25 m e no rumo dela. Cruzar a esquina não conta, e reler os mesmos pulsos não aumenta o percentual. Só o servidor calcula. O avanço fica salvo no BDO. Depois do aterro, continua de onde parou. Fora de ordem: marca o que passou e retoma no passo pendente mais perto.
- O rastreador tem ~10 s mais o atraso da API: nesta fase a instrução é de apoio visual. Curva a curva com voz só com GPS do celular (seção 13).
- Este percentual é da trajetória sugerida e não substitui o do Rota ao Vivo (seção 12).
- Rota sem arquivo: mostrar só o contorno e avisar "trajetória ainda não disponível".

## 13. Navegação com voz
- Posição pelo GPS do celular, com a tela acesa. O rastreador (~10 s, fora o atraso da API) não serve para orientar curva.
- Guia até a rota e, dentro dela, pelos trechos que faltam, respeitando mão única.
- Recalcula se sair do caminho ou se outro caminhão fizer o trecho.
- Se a via não tiver sentido cadastrado, tratar como mão dupla e avisar que é suposição.

## 14. Verificação dos dados
Regra geral: nunca corrigir nem apagar um dado sozinho. Marcar, perguntar ou avisar. Guardar sempre o original.
**Rastreio**
- Descartar do cálculo, mantendo guardado e marcado: pulso repetido, fora de ordem, com horário futuro, coordenada zerada ou salto que exija mais de 120 km/h.
- Mais de 5 min sem pulso só é "sem sinal" se o caminhão tiver mudado de lugar (mais de 200 m) nesse intervalo. Parado no mesmo lugar é motor desligado. Só o horário que cair no intervalo fica "aproximado", não o BDO inteiro.
- Hodômetro que diminui ou salta: não usar no cálculo. Comparar com a distância do GPS e marcar se a diferença passar de 10%.
**Motorista** (perguntar na hora, em uma frase, com "Corrigir" e "Está certo")
- Km ou horário menor que o anterior; km do painel menor que o do último BDO da mesma placa.
- Horas de horímetro maiores que o tempo entre saída e chegada.
- Entrada menos saída diferente do peso líquido; peso com 3 dígitos ou menos; ticket repetido.
- Peso vazio muito diferente dos tickets anteriores da mesma placa. Só comparar com 5 tickets ou mais.
**Cruzamento**: cada horário e km recebe um estado:
- Confirmado: valor digitado pelo motorista (origem "motorista") ou do ticket bate com o rastreio (até 15 min, até 3 km). Campo preenchido sozinho pelo rastreio é "Só rastreio", mesmo com os dois valores iguais.
- Divergente: não batem. Mostrar os dois valores.
- Só rastreio / Só motorista: há uma fonte só.
- Sem dado.
**BDO**: verde (tudo confirmado ou só rastreio sem falha), amarelo (algo aproximado ou com uma fonte só do motorista). O km do painel na saída sempre vem só do motorista: não deixa amarelo se for maior ou igual ao do último BDO da placa, vermelho (divergente). O Tráfego resolve o vermelho escolhendo o valor, com motivo, e a cor é recalculada.

## 15. Checklist 3D e visual do motorista
- Caminhão compactador 3D na tela, original e simples (poucos polígonos, feito em código, sem marca), que gira com o dedo.
- Cinco paradas, com a câmera indo sozinha para cada uma:
  1. Frente: lanternas e faróis, setas e pisca-alerta, água do radiador, óleo do motor.
  2. Lado esquerdo: pneus, lataria.
  3. Traseira: lanternas stop, lanternas auxiliares, caixa de chorume.
  4. Lado direito: pneus, lataria.
  5. Cabine: extintor, triângulo, rádio, velocímetro, cabine limpa. "Abastecido?", "Lavado?" e ferramentas são perguntas à parte, com Sim/Não e quantidade: não são defeito e nunca são respondidas pelo "Tudo certo aqui".
- Em cada parada, as peças ficam destacadas no caminhão. Dois caminhos: botão grande "Tudo certo aqui", ou tocar na peça com defeito. Nada vem marcado antes do toque. Com defeito já marcado, o botão vira "O resto está certo" e nunca apaga o defeito. Todo defeito pode ser desfeito e tem a própria foto e observação.
- Defeito: a peça fica vermelha e pede foto ou observação curta (falada ou digitada). Certo fica verde. Pneu: tocar no próprio pneu e escolher careca ou avariado; a posição é gravada sozinha.
- Defeito da saída aparece em amarelo na chegada, para o motorista confirmar se continua.
- Gravar os mesmos campos da seção 4 (o PDF não muda) e o horário de cada parada.
- Meta: checklist sem defeito em até 1 minuto, com uma mão. Botões de no mínimo 56 px, letra de no mínimo 18 px, alto contraste para sol e noite, ícone junto do texto.
- Lado esquerdo é o lado do motorista: olhando para ele, a frente do caminhão fica à esquerda da tela. Vale para 3D e 2D.
- Eixo traseiro com rodado duplo: no pneu traseiro, perguntar "de dentro" ou "de fora".
- O modelo 3D pronto e aprovado está em docs/modelo3d/checklist3d.js: usar como está, sem redesenhar.
- Tipo pela placa: truck (6x2, dois eixos traseiros) = VCK0D86, VBB5G81, VBD5E96, VBE5G52, VCE0E14, SCN4B49, SCN2I79. Os demais da coleta são toco (4x2).
- Truck tem 2 pneus a mais no checklist: `pneu_ue` e `pneu_ud` (último eixo). Vale também para o 2D.
- Modelo do caminhão: cabine avançada (sem capô), para-brisa inclinado, caçamba compactadora arredondada, compactador traseiro inclinado, rodas redondas com calota, faróis e lanternas reconhecíveis, sombra no chão. O caminhão mantém as cores próprias; só o contorno ou o brilho da peça da parada pulsa em amarelo. Desenho ocupando pelo menos 40% da altura da tela, fundo claro em degradê.
- Tela inicial do BDO: só placa e rota. Data, turno e prefixo entram sozinhos e podem ser corrigidos.
- Funciona sem internet e em Android simples. Sem suporte a 3D ou se ficar lento: trocar sozinho por desenho 2D com as mesmas paradas.
- O mesmo visual vale para o app do motorista inteiro: uma ação por tela, linha do tempo da viagem no topo e o próximo passo sempre em destaque.

## 16. Telas simples da viagem
Regra: o motorista só digita o que o rastreio não sabe. O resto aparece pronto, com um link "Corrigir" que abre o formulário completo atual. Nenhum campo gravado muda; o PDF e a verificação continuam iguais.
- **Tela "Agora"**: depois do checklist, uma tela só, que troca sozinha pelo rastreio: Na garagem > Indo para a rota > Na rota > Indo para o aterro > No aterro > Escolher destino > Voltando para a base > Na base. Mostra rota, hora de início da etapa e o único botão que importa naquele momento. Sem rastreio: mostrar "sem dado" e um botão para o motorista avançar a etapa, gravando a origem como motorista.
- **Equipe**: "Mesma equipe do último BDO?" com os nomes e um botão Sim. Não: busca por nome, um campo só, e os escolhidos viram etiquetas (até 4 coletores e 1 fiscal). Troca de equipe fica no "Corrigir".
- **Saída**: só km do painel e horímetro, com teclado numérico. Horário automático.
- **Ticket**: foto primeiro; depois nº, peso de entrada e peso de saída. O líquido é calculado e o motorista confirma: "8.240 kg, igual ao ticket?". Placa, motorista, rota, produto, fornecedor, cliente e tipo de carga entram sozinhos, repetindo o último ticket confirmado da placa. Horários de entrada e saída vêm do rastreio e podem ser corrigidos.
- **Almoço**: botão "Comecei o almoço" / "Voltei do almoço" na tela "Agora". Opcional.
- **Chegada**: horímetro; km já calculado, só confirmar. Depois o checklist.
- **Fechamento** em uma tela: "Algum problema mecânico?" e "Serviço concluído?" com Sim/Não. Sim no primeiro abre direção, freios, hidráulico, outro e descrição. Não no segundo pede justificativa. Assinatura e Enviar na mesma tela.
- Sem "Etapa X de 12". Datas em dia/mês/ano e horas em 24 h.
- Meta: fora do checklist, no máximo 8 toques e 5 números digitados por dia com uma viagem.
