import { Test, TestingModule } from '@nestjs/testing';
import { StoreBannersService } from './store-banners.service';
import { PrismaService } from '../../../common/prisma.service';

describe('StoreBannersService', () => {
  let service: StoreBannersService;
  let prisma: {
    storeBanner: { findMany: jest.Mock; create: jest.Mock; findUnique: jest.Mock; update: jest.Mock };
    promotionCampaign: { findMany: jest.Mock };
    product: { findMany: jest.Mock };
  };

  const baseBanner = (overrides: Partial<Record<string, unknown>> = {}) => ({
    id: 'banner-1',
    active: true,
    slot: 'hero',
    targetCategory: null,
    linkType: 'url',
    linkValue: null,
    campaignErpId: null,
    startDate: null,
    endDate: null,
    ...overrides,
  });

  beforeEach(async () => {
    prisma = {
      storeBanner: {
        findMany: jest.fn(),
        create: jest.fn((args) => Promise.resolve(args.data)),
        findUnique: jest.fn(),
        update: jest.fn((args) => Promise.resolve(args.data)),
      },
      promotionCampaign: { findMany: jest.fn().mockResolvedValue([]) },
      product: { findMany: jest.fn() },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [StoreBannersService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<StoreBannersService>(StoreBannersService);
  });

  it('esconde banner vinculado a encarte sincronizado e fora da vigencia da campanha', async () => {
    prisma.storeBanner.findMany.mockResolvedValue([baseBanner({ campaignErpId: 42 })]);
    prisma.promotionCampaign.findMany.mockResolvedValue([
      { erpCampaignId: 42, name: 'Encarte 42', active: true, startDate: new Date('2020-01-01'), endDate: new Date('2020-01-02') },
    ]);
    prisma.product.findMany.mockResolvedValue([]);

    const visible = await service.findActive();

    expect(visible).toHaveLength(0);
  });

  it('mostra banner vinculado a encarte sincronizado e dentro da vigencia', async () => {
    const now = new Date();
    prisma.storeBanner.findMany.mockResolvedValue([baseBanner({ campaignErpId: 42 })]);
    prisma.promotionCampaign.findMany.mockResolvedValue([
      {
        erpCampaignId: 42,
        name: 'Encarte 42',
        active: true,
        startDate: new Date(now.getTime() - 86400000),
        endDate: new Date(now.getTime() + 86400000),
      },
    ]);
    prisma.product.findMany.mockResolvedValue([]);

    const visible = await service.findActive();

    expect(visible).toHaveLength(1);
  });

  // Encarte configurado mas ainda nao sincronizado: cai no fallback de
  // startDate/endDate proprios do banner (ver comentario em findActive).
  it('usa startDate/endDate do banner como fallback quando o encarte ainda nao sincronizou', async () => {
    const now = new Date();
    prisma.storeBanner.findMany.mockResolvedValue([
      baseBanner({ campaignErpId: 99, endDate: new Date(now.getTime() - 86400000) }),
    ]);
    prisma.promotionCampaign.findMany.mockResolvedValue([]); // encarte 99 nao existe ainda
    prisma.product.findMany.mockResolvedValue([]);

    const visible = await service.findActive();

    expect(visible).toHaveLength(0);
  });

  it('fica visivel quando o encarte nao sincronizou e o banner nao tem vigencia manual', async () => {
    prisma.storeBanner.findMany.mockResolvedValue([baseBanner({ campaignErpId: 99 })]);
    prisma.promotionCampaign.findMany.mockResolvedValue([]);
    prisma.product.findMany.mockResolvedValue([]);

    const visible = await service.findActive();

    expect(visible).toHaveLength(1);
  });

  it('respeita startDate/endDate proprios quando nao ha encarte vinculado', async () => {
    const now = new Date();
    prisma.storeBanner.findMany.mockResolvedValue([
      baseBanner({ startDate: new Date(now.getTime() + 86400000) }), // agendado pro futuro
    ]);
    prisma.promotionCampaign.findMany.mockResolvedValue([]);
    prisma.product.findMany.mockResolvedValue([]);

    const visible = await service.findActive();

    expect(visible).toHaveLength(0);
  });

  const validPayload = () => ({
    name: 'Banner válido',
    desktopImageUrl: '/uploads/banner.jpg',
    slot: 'hero',
    linkType: 'url',
    linkTarget: '_self' as const,
    pages: 'home',
    align: 'left' as const,
  });

  describe('validação de payload (create/update)', () => {
    it('cria normalmente com um payload valido', async () => {
      await expect(service.create(validPayload())).resolves.toBeDefined();
      expect(prisma.storeBanner.create).toHaveBeenCalled();
    });

    it('rejeita slot fora do enum', () => {
      expect(() => service.create({ ...validPayload(), slot: 'banner-gigante' })).toThrow(/slot inválido/i);
    });

    it('rejeita linkType fora do enum', () => {
      expect(() => service.create({ ...validPayload(), linkType: 'whatsapp' })).toThrow(/linkType inválido/i);
    });

    it('aceita linkType=campaign (destino "Produtos do Encarte")', async () => {
      await expect(
        service.create({ ...validPayload(), linkType: 'campaign', linkValue: '375', campaignErpId: 375 }),
      ).resolves.toBeDefined();
    });

    it('exige targetCategory quando slot = category', () => {
      expect(() => service.create({ ...validPayload(), slot: 'category', targetCategory: null })).toThrow(
        /targetCategory é obrigatório/i,
      );
    });

    it('aceita align = center', async () => {
      await expect(service.create({ ...validPayload(), align: 'center' })).resolves.toBeDefined();
    });

    it('rejeita align fora do enum', () => {
      expect(() => service.create({ ...validPayload(), align: 'justified' })).toThrow(/align inválido/i);
    });

    it('aceita displayDuration inteiro dentro da faixa', async () => {
      await expect(service.create({ ...validPayload(), displayDuration: 10 })).resolves.toBeDefined();
    });

    it('rejeita displayDuration fracionado, zerado, negativo ou acima de 60', () => {
      for (const invalid of [0, -3, 7.5, 61]) {
        expect(() => service.create({ ...validPayload(), displayDuration: invalid })).toThrow(
          /displayDuration inválido/i,
        );
      }
    });

    it('aceita slot = category quando targetCategory esta preenchido', async () => {
      await expect(
        service.create({ ...validPayload(), slot: 'category', targetCategory: 'ACOUGUE' }),
      ).resolves.toBeDefined();
    });

    it('rejeita name vazio na criação', () => {
      expect(() => service.create({ ...validPayload(), name: '   ' })).toThrow(/name é obrigatório/i);
    });

    it('rejeita desktopImageUrl vazio na criação', () => {
      expect(() => service.create({ ...validPayload(), desktopImageUrl: '' })).toThrow(
        /desktopImageUrl é obrigatório/i,
      );
    });

    it('PATCH parcial (so reordenar) nao exige name/desktopImageUrl de novo', async () => {
      prisma.storeBanner.findUnique.mockResolvedValue({ id: 'b1', desktopImageUrl: '/uploads/x.jpg', mobileImageUrl: null });
      await expect(service.update('b1', { order: 3 })).resolves.toBeDefined();
    });

    it('PATCH que troca o slot pra category exige targetCategory mesmo sem tocar outros campos', async () => {
      prisma.storeBanner.findUnique.mockResolvedValue({ id: 'b1', desktopImageUrl: '/uploads/x.jpg', mobileImageUrl: null });
      await expect(service.update('b1', { slot: 'category' })).rejects.toThrow(/targetCategory é obrigatório/i);
    });
  });

  // 23/12/2026: o admin guarda a resposta do salvar como o banner em edicao. Ela
  // vinha sem campaignFound, e o formulario passava a dizer "encarte ainda nao
  // sincronizado" mesmo com o encarte sincronizado desde setembro.
  describe('resposta de salvar traz o estado do encarte (igual a listagem)', () => {
    const campaign = { erpCampaignId: 372, name: 'ENCARTE FINAL SEMANA NR', customerName: null, active: true, startDate: new Date('2026-12-23'), endDate: new Date('2027-01-01') };

    it('update devolve campaignFound=true e nome/fim quando o encarte existe', async () => {
      prisma.storeBanner.findUnique.mockResolvedValue({ id: 'b1', desktopImageUrl: '/uploads/a.webp', mobileImageUrl: null });
      prisma.storeBanner.update.mockResolvedValue({ id: 'b1', campaignErpId: 372 });
      prisma.promotionCampaign.findMany.mockResolvedValue([campaign]);

      const result = await service.update('b1', { campaignErpId: 372 });

      expect(result).toMatchObject({ campaignFound: true, campaignName: 'ENCARTE FINAL SEMANA NR', campaignEndDate: campaign.endDate });
    });

    it('update devolve campaignFound=false quando o encarte nao existe no catalogo', async () => {
      prisma.storeBanner.findUnique.mockResolvedValue({ id: 'b1', desktopImageUrl: '/uploads/a.webp', mobileImageUrl: null });
      prisma.storeBanner.update.mockResolvedValue({ id: 'b1', campaignErpId: 999 });
      prisma.promotionCampaign.findMany.mockResolvedValue([]);

      const result = await service.update('b1', { campaignErpId: 999 });

      expect(result).toMatchObject({ campaignFound: false, campaignName: null });
    });

    it('create tambem devolve campaignFound; sem encarte vinculado vem null', async () => {
      prisma.storeBanner.create.mockResolvedValue({ id: 'b2', campaignErpId: null });
      const result = await service.create(validPayload());
      expect(result).toMatchObject({ campaignFound: null, campaignName: null });
    });
  });

  // 23/12/2026: trocar a foto de um banner que nao tinha foto mobile dava
  // "Erro interno do servidor" (extractFilenameFromUrl(null)), e antes de
  // estourar a troca ja tinha apagado a foto desktop antiga do disco, deixando
  // o banner no ar com a imagem quebrada.
  describe('troca de foto no PATCH', () => {
    it('adiciona foto mobile num banner que nao tinha (mobileImageUrl null)', async () => {
      prisma.storeBanner.findUnique.mockResolvedValue({ id: 'b1', desktopImageUrl: '/uploads/velha.webp', mobileImageUrl: null });
      const deleteFile = jest.spyOn(service as any, 'deleteFile').mockResolvedValue(undefined);

      await expect(
        service.update('b1', { desktopImageUrl: '/uploads/nova.webp', mobileImageUrl: '/uploads/nova-m.webp' }),
      ).resolves.toBeDefined();

      expect(prisma.storeBanner.update).toHaveBeenCalled();
      expect(deleteFile).toHaveBeenCalledTimes(1);
      expect(deleteFile).toHaveBeenCalledWith('velha.webp');
    });

    it('so apaga a foto antiga depois que o banco gravou a nova', async () => {
      prisma.storeBanner.findUnique.mockResolvedValue({ id: 'b1', desktopImageUrl: '/uploads/velha.webp', mobileImageUrl: '/uploads/velha-m.webp' });
      prisma.storeBanner.update.mockRejectedValue(new Error('banco fora'));
      const deleteFile = jest.spyOn(service as any, 'deleteFile').mockResolvedValue(undefined);

      await expect(
        service.update('b1', { desktopImageUrl: '/uploads/nova.webp', mobileImageUrl: '/uploads/nova-m.webp' }),
      ).rejects.toThrow('banco fora');

      expect(deleteFile).not.toHaveBeenCalled();
    });

    it('nao apaga a foto antiga quando a URL nao mudou', async () => {
      prisma.storeBanner.findUnique.mockResolvedValue({ id: 'b1', desktopImageUrl: '/uploads/a.webp', mobileImageUrl: null });
      const deleteFile = jest.spyOn(service as any, 'deleteFile').mockResolvedValue(undefined);

      await service.update('b1', { desktopImageUrl: '/uploads/a.webp', mobileImageUrl: null });

      expect(deleteFile).not.toHaveBeenCalled();
    });
  });
});
