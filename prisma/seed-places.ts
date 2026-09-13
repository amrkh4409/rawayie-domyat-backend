// prisma/seed-places.ts

import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  Locale,
  PlaceMediaType,
  PlaceMediaProvider,
  PlaceStatus,
  PrismaClient,
} from 'generated/prisma/client';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not set - check your .env file');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

async function main() {
  console.log('🌱 Seeding Place Categories & Places for Damietta...');

  // Find an admin user to associate with created places
  let author = await prisma.user.findFirst({
    where: { role: { in: ['ADMIN', 'SUPER_ADMIN', 'EDITOR'] } },
  });

  if (!author) {
    author = await prisma.user.findFirst();
  }

  if (!author) {
    throw new Error('No user found in database. Run main seed first.');
  }

  // 1. Seed Categories
  const categoriesData = [
    {
      slug: 'tourism',
      icon: 'landmark',
      color: '#0284C7',
      order: 1,
      translations: [
        {
          locale: Locale.AR,
          name: 'معالم وسياحة',
          description: 'أهم المزارات والمعالم السياحية والتاريخية في دمياط ورأس البر',
        },
        {
          locale: Locale.EN,
          name: 'Tourism & Landmarks',
          description: 'Iconic tourist and historical landmarks in Damietta and Ras El Bar',
        },
      ],
    },
    {
      slug: 'hospitals',
      icon: 'hospital',
      color: '#E11D48',
      order: 2,
      translations: [
        {
          locale: Locale.AR,
          name: 'مستشفيات ومراكز طبية',
          description: 'المستشفيات والمراكز الطبية والعيادات والطوارئ',
        },
        {
          locale: Locale.EN,
          name: 'Hospitals & Healthcare',
          description: 'Hospitals, medical centers, clinics, and emergency rooms',
        },
      ],
    },
    {
      slug: 'schools-universities',
      icon: 'graduation-cap',
      color: '#8B5CF6',
      order: 3,
      translations: [
        {
          locale: Locale.AR,
          name: 'مدارس وجامعات',
          description: 'الجامعات والكليات والمعاهد والمدارس في محافظة دمياط',
        },
        {
          locale: Locale.EN,
          name: 'Schools & Universities',
          description: 'Universities, colleges, and educational institutes in Damietta',
        },
      ],
    },
    {
      slug: 'furniture',
      icon: 'armchair',
      color: '#D97706',
      order: 4,
      translations: [
        {
          locale: Locale.AR,
          name: 'أثاث وصناعات دمياطية',
          description: 'معارض ومصانع الأثاث ومدينة دمياط للأثاث والحرف التراثية',
        },
        {
          locale: Locale.EN,
          name: 'Furniture & Crafts',
          description: 'Furniture showrooms, Damietta Furniture City, and artisan workshops',
        },
      ],
    },
    {
      slug: 'restaurants-cafes',
      icon: 'utensils',
      color: '#10B981',
      order: 5,
      translations: [
        {
          locale: Locale.AR,
          name: 'مطاعم وحلويات ومقاهي',
          description: 'أشهر مطاعم الأسماك والحلويات الدمياطية والمقاهي',
        },
        {
          locale: Locale.EN,
          name: 'Restaurants & Confectioneries',
          description: 'Famous seafood restaurants, traditional Damietta sweets, and cafes',
        },
      ],
    },
    {
      slug: 'transportation',
      icon: 'bus',
      color: '#6366F1',
      order: 6,
      translations: [
        {
          locale: Locale.AR,
          name: 'مواقف ومحطات النقل',
          description: 'مواقف الميكروباص، محطات القطار، ومعديات النيل',
        },
        {
          locale: Locale.EN,
          name: 'Transport Hubs & Stations',
          description: 'Microbus terminals, railway stations, and Nile ferries',
        },
      ],
    },
  ];

  const categoryMap = new Map<string, string>();

  for (const cat of categoriesData) {
    const upserted = await prisma.placeCategory.upsert({
      where: { slug: cat.slug },
      create: {
        slug: cat.slug,
        icon: cat.icon,
        color: cat.color,
        order: cat.order,
        translations: {
          create: cat.translations,
        },
      },
      update: {
        icon: cat.icon,
        color: cat.color,
        order: cat.order,
      },
    });

    for (const t of cat.translations) {
      await prisma.placeCategoryTranslation.upsert({
        where: {
          categoryId_locale: {
            categoryId: upserted.id,
            locale: t.locale,
          },
        },
        create: {
          categoryId: upserted.id,
          locale: t.locale,
          name: t.name,
          description: t.description,
        },
        update: {
          name: t.name,
          description: t.description,
        },
      });
    }

    categoryMap.set(cat.slug, upserted.id);
  }

  console.log(`✅ Seeded ${categoryMap.size} place categories.`);

  // 2. Seed Landmark Places
  const placesData = [
    {
      slug: 'ras-el-bar-lighthouse',
      status: PlaceStatus.PUBLISHED,
      latitude: 31.5152,
      longitude: 31.8364,
      phone: '0572520000',
      email: 'info@raselbar.gov.eg',
      website: 'https://damietta.gov.eg',
      googleMapsUrl: 'https://maps.google.com/?q=31.5152,31.8364',
      isFeatured: true,
      isVerified: true,
      categorySlug: 'tourism',
      openingHours: {
        saturday: { open: '00:00', close: '23:59', closed: false },
        sunday: { open: '00:00', close: '23:59', closed: false },
        monday: { open: '00:00', close: '23:59', closed: false },
        tuesday: { open: '00:00', close: '23:59', closed: false },
        wednesday: { open: '00:00', close: '23:59', closed: false },
        thursday: { open: '00:00', close: '23:59', closed: false },
        friday: { open: '00:00', close: '23:59', closed: false },
      },
      translations: [
        {
          locale: Locale.AR,
          name: 'منارة رأس البر (منطقة اللسان)',
          shortDescription: 'نقطة التقاء نهر النيل العظيم بالبحر الأبيض المتوسط في مشهد فريد عالمياً',
          description: `<p>تعتبر <strong>منارة رأس البر</strong> الواقعة في منطقة <em>اللسان</em> إحدى أشهر معالم محافظة دمياط وجمهورية مصر العربية، حيث يلتقي فرع دمياط لنهر النيل بمياه البحر الأبيض المتوسط في مشهد طبيعي ساحر يجسد قوله تعالى: <em>"مرج البحرين يلتقيان بينهما برزخ لا يبغيان"</em>.</p><p>تضم المنطقة ممشى سياحياً مطوراً، ساحات مفتوحة، ومطاعم ومقاهي تطل مباشرة على المياه الصافية، وتعد مقصداً رئيسياً لزوار المدينة للاستمتاع بغروب الشمس والنسيم العليل.</p>`,
          address: 'ممشى اللسان السياحي، رأس البر، دمياط',
          extraInfo: {
            admission: 'دخول مجاني',
            facilities: ['ممشى ممهد', 'مقاعد للجلوس', 'مقاهي ومطاعم', 'مواقف سيارات قريبة'],
          },
        },
        {
          locale: Locale.EN,
          name: 'Ras El Bar Lighthouse (El Lessan)',
          shortDescription: 'The majestic meeting point where the Nile River converges with the Mediterranean Sea',
          description: `<p>The <strong>Ras El Bar Lighthouse</strong> at <em>El Lessan</em> is one of the most iconic geographical and tourist landmarks in Egypt, marking the exact spot where the Nile's Damietta branch flows into the Mediterranean Sea.</p><p>The surrounding promenade features paved walking paths, open viewing decks, and scenic cafes offering panoramic views of the water at sunset.</p>`,
          address: 'El Lessan Promenade, Ras El Bar, Damietta',
          extraInfo: {
            admission: 'Free admission',
            facilities: ['Paved walkway', 'Public seating', 'Cafes & dining', 'Nearby parking'],
          },
        },
      ],
      media: [
        {
          type: PlaceMediaType.IMAGE,
          provider: PlaceMediaProvider.EXTERNAL,
          url: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1600&q=80',
          thumbnailUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=600&q=80',
          title: 'بانوراما اللسان والمنارة',
          caption: 'إطلالة على مياه البحر الأبيض المتوسط وممشى اللسان',
          sortOrder: 0,
        },
        {
          type: PlaceMediaType.IMAGE,
          provider: PlaceMediaProvider.EXTERNAL,
          url: 'https://images.unsplash.com/photo-1509233725247-49e657c54213?auto=format&fit=crop&w=1600&q=80',
          thumbnailUrl: 'https://images.unsplash.com/photo-1509233725247-49e657c54213?auto=format&fit=crop&w=600&q=80',
          title: 'منظر الغروب عند اللسان',
          caption: 'غروب الشمس الساحر عند نقطة التقاء البحر والنهر',
          sortOrder: 1,
        },
        {
          type: PlaceMediaType.VIDEO,
          provider: PlaceMediaProvider.YOUTUBE,
          url: 'https://www.youtube.com/watch?v=ScMzIvxBSi4',
          thumbnailUrl: 'https://img.youtube.com/vi/ScMzIvxBSi4/hqdefault.jpg',
          title: 'جولة تعريفية باللسان ومنارة رأس البر',
          caption: 'فيديو وثائقي قصير يوضح معالم منطقة اللسان',
          sortOrder: 2,
          metadata: { youtubeId: 'ScMzIvxBSi4' },
        },
      ],
    },
    {
      slug: 'amr-ibn-al-aas-mosque-damietta',
      status: PlaceStatus.PUBLISHED,
      latitude: 31.4165,
      longitude: 31.8133,
      isFeatured: true,
      isVerified: true,
      categorySlug: 'tourism',
      googleMapsUrl: 'https://maps.google.com/?q=31.4165,31.8133',
      translations: [
        {
          locale: Locale.AR,
          name: 'جامع عمرو بن العاص (جامع الفتح)',
          shortDescription: 'ثاني أقدم مسجد بني في مصر وأفريقيا بعد جامع عمرو بن العاص بالفسطاط',
          description: `<p>يعد <strong>جامع عمرو بن العاص بدمياط</strong> (المعروف أيضاً باسم جامع الفتح أو جامع أبو المعاطي) صرحاً إسلامياً وأثرياً فريداً، حيث شُيّد في عام 21 هجرية إبان الفتح الإسلامي لمصر بقيادة المقداد بن الأسود في عهد عمرو بن العاص.</p><p>يتميز المسجد بعمارته الإسلامية العريقة، وصحنه المكشوف المحاط بأربعة أروقة مسقوفة بأعمدة رخامية تاريخية.</p>`,
          address: 'ميدان أبو المعاطي، مدينة دمياط القديمة',
          extraInfo: {
            builtYear: '21 هـ / 642 م',
            historicalImportance: 'ثاني أقدم جامع في أفريقيا',
          },
        },
        {
          locale: Locale.EN,
          name: 'Amr Ibn Al-Aas Mosque (Al-Fateh Mosque)',
          shortDescription: 'The second oldest mosque built in Egypt and Africa, founded in 21 AH (642 AD)',
          description: `<p>The <strong>Amr Ibn Al-Aas Mosque in Damietta</strong>, also known as Al-Fateh Mosque, stands as a grand historic landmark built shortly after the Arab conquest of Egypt.</p><p>It features a classic Islamic courtyard surrounded by colonnaded porticoes with antique marble columns.</p>`,
          address: 'Abu El-Maati Square, Old Damietta City',
          extraInfo: {
            builtYear: '21 AH / 642 AD',
            historicalImportance: 'Second oldest mosque in Africa',
          },
        },
      ],
      media: [
        {
          type: PlaceMediaType.IMAGE,
          provider: PlaceMediaProvider.EXTERNAL,
          url: 'https://images.unsplash.com/photo-1542662565-7e4b66bae529?auto=format&fit=crop&w=1600&q=80',
          thumbnailUrl: 'https://images.unsplash.com/photo-1542662565-7e4b66bae529?auto=format&fit=crop&w=600&q=80',
          title: 'الصحن الداخلي للمسجد',
          caption: 'الأعمدة الرخامية والأروقة التاريخية للجامع',
          sortOrder: 0,
        },
      ],
    },
    {
      slug: 'damietta-specialized-hospital',
      status: PlaceStatus.PUBLISHED,
      latitude: 31.418,
      longitude: 31.808,
      phone: '0572322222',
      isFeatured: false,
      isVerified: true,
      categorySlug: 'hospitals',
      googleMapsUrl: 'https://maps.google.com/?q=31.4180,31.8080',
      openingHours: {
        saturday: { open: '00:00', close: '23:59', closed: false },
        sunday: { open: '00:00', close: '23:59', closed: false },
        monday: { open: '00:00', close: '23:59', closed: false },
        tuesday: { open: '00:00', close: '23:59', closed: false },
        wednesday: { open: '00:00', close: '23:59', closed: false },
        thursday: { open: '00:00', close: '23:59', closed: false },
        friday: { open: '00:00', close: '23:59', closed: false },
      },
      translations: [
        {
          locale: Locale.AR,
          name: 'مستشفى دمياط التخصصي',
          shortDescription: 'صرح طبي حكومي متكامل يقدم خدمات الطوارئ والجراحات الدقيقة والرعاية المركزة',
          description: `<p>يقدم <strong>مستشفى دمياط التخصصي</strong> التابع لأمانة المراكز الطبية المتخصصة خدمات علاجية وجراحية متقدمة لأبناء المحافظة، ويضم أقساماً متطورة للطوارئ، العناية المركزة، جراحة القلب، وقسطرة الأوعية الدموية.</p>`,
          address: 'شارع الأعصر، كورنيش النيل، مدينة دمياط',
          extraInfo: {
            emergency24_7: true,
            icuAvailable: true,
          },
        },
        {
          locale: Locale.EN,
          name: 'Damietta Specialized Hospital',
          shortDescription: 'Comprehensive public healthcare facility with 24/7 emergency and intensive care services',
          description: `<p><strong>Damietta Specialized Hospital</strong> offers premier inpatient and emergency healthcare services, equipped with modern ICUs, cardiac care units, and specialized surgical theaters.</p>`,
          address: 'Al-Aasar St, Nile Corniche, Damietta',
          extraInfo: {
            emergency24_7: true,
            icuAvailable: true,
          },
        },
      ],
    },
    {
      slug: 'damietta-university',
      status: PlaceStatus.PUBLISHED,
      latitude: 31.442,
      longitude: 31.67,
      phone: '0572403980',
      website: 'https://www.du.edu.eg',
      isFeatured: true,
      isVerified: true,
      categorySlug: 'schools-universities',
      googleMapsUrl: 'https://maps.google.com/?q=31.4420,31.6700',
      translations: [
        {
          locale: Locale.AR,
          name: 'جامعة دمياط',
          shortDescription: 'الصرح الأكاديمي والبحثي الرائد في محافظة دمياط بمدينة دمياط الجديدة',
          description: `<p>تأسست <strong>جامعة دمياط</strong> كجامعة حكومية مستقلة تضم كليات الفنون التطبيقية، العلوم، التربية، الهندسة، التجارة، الزراعة، الحاسبات والذكاء الاصطناعي، والطب البشري، وتتميز بتصميم حرمها الجامعي الحديث بدمياط الجديدة.</p>`,
          address: 'الحي الرابع، مدينة دمياط الجديدة',
        },
        {
          locale: Locale.EN,
          name: 'Damietta University',
          shortDescription: 'The leading public research and academic university in New Damietta',
          description: `<p><strong>Damietta University</strong> is a prominent Egyptian public university featuring faculties of Applied Arts, Engineering, Computer Science & AI, Medicine, Science, and Education in a modern campus setting.</p>`,
          address: '4th District, New Damietta City',
        },
      ],
    },
  ];

  for (const p of placesData) {
    const categoryId = categoryMap.get(p.categorySlug);
    if (!categoryId) continue;

    const upserted = await prisma.place.upsert({
      where: { slug: p.slug },
      create: {
        slug: p.slug,
        status: p.status,
        latitude: p.latitude,
        longitude: p.longitude,
        phone: p.phone,
        email: p.email,
        website: p.website,
        googleMapsUrl: p.googleMapsUrl,
        openingHours: p.openingHours,
        isFeatured: p.isFeatured,
        isVerified: p.isVerified,
        categoryId,
        createdById: author.id,
        translations: {
          create: p.translations,
        },
      },
      update: {
        latitude: p.latitude,
        longitude: p.longitude,
        phone: p.phone,
        email: p.email,
        website: p.website,
        googleMapsUrl: p.googleMapsUrl,
        openingHours: p.openingHours,
        isFeatured: p.isFeatured,
        isVerified: p.isVerified,
        categoryId,
      },
    });

    for (const t of p.translations) {
      await prisma.placeTranslation.upsert({
        where: {
          placeId_locale: {
            placeId: upserted.id,
            locale: t.locale,
          },
        },
        create: {
          placeId: upserted.id,
          locale: t.locale,
          name: t.name,
          shortDescription: t.shortDescription,
          description: t.description,
          address: t.address,
          extraInfo: (t as any).extraInfo ?? null,
        },
        update: {
          name: t.name,
          shortDescription: t.shortDescription,
          description: t.description,
          address: t.address,
          extraInfo: (t as any).extraInfo ?? null,
        },
      });
    }

    // Seed Media if available
    if (p.media && p.media.length > 0) {
      await prisma.placeMedia.deleteMany({ where: { placeId: upserted.id } });
      await prisma.placeMedia.createMany({
        data: p.media.map((m) => ({
          placeId: upserted.id,
          type: m.type,
          provider: m.provider,
          url: m.url,
          thumbnailUrl: m.thumbnailUrl,
          title: m.title,
          caption: m.caption,
          sortOrder: m.sortOrder,
          metadata: m.metadata,
        })),
      });
    }
  }

  console.log(`✅ Seeded ${placesData.length} iconic Damietta places with galleries and translations.`);
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
