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
{
    slug: 'damietta-railway-station',
    latitude: 31.4172,
    longitude: 31.8145,
    phone: '0572223000',
    email: 'info@enr.gov.eg',
    website: 'https://enr.gov.eg',
    googleMapsUrl: 'https://maps.google.com/?q=31.4172,31.8145',
    isFeatured: true,
    isVerified: true,
    openingHours: {
      saturday: { open: '05:00', close: '23:30', closed: false },
      sunday: { open: '05:00', close: '23:30', closed: false },
      monday: { open: '05:00', close: '23:30', closed: false },
      tuesday: { open: '05:00', close: '23:30', closed: false },
      wednesday: { open: '05:00', close: '23:30', closed: false },
      thursday: { open: '05:00', close: '23:30', closed: false },
      friday: { open: '05:00', close: '23:30', closed: false },
    },
    ar: {
      name: 'محطة قطار دمياط (السكة الحديد)',
      shortDescription: 'المحطة المركزية لقطارات السكة الحديد الرابطة بين دمياط والمنصورة وطنطا والقاهرة والإسكندرية',
      description: '<p>تعتبر <strong>محطة قطار دمياط</strong> شريان النقل السككي الرئيسي للمحافظة، حيث توفر رحلات قطارات يومية مباشرة إلى القاهرة والمنصورة والإسكندرية عبر خط الدلتا، وتضم صالة تذاكر ومرافق استراحة للمسافرين بموقع استراتيجي في قلب المدينة بميدان المحطة.</p>',
      address: 'ميدان المحطة، شارع التحرير، وسط مدينة دمياط',
      extraInfo: {
        trainLines: ['خط دمياط - طنطا - القاهرة', 'خط دمياط - المنصورة'],
        facilities: ['شبابيك تذاكر', 'استراحة ركاب', 'أكشاك خدمات', 'موقف تاكسي وسيارات أجرة'],
        transportType: 'قطارات سكة حديد'
      }
    },
    en: {
      name: 'Damietta Railway Station',
      shortDescription: 'Central passenger rail terminal connecting Damietta to Mansoura, Tanta, Cairo, and Alexandria',
      description: '<p>The <strong>Damietta Railway Station</strong> serves as the primary passenger rail gateway in Damietta Governorate, offering scheduled services to Cairo, Mansoura, and Alexandria with ticketing offices and passenger amenities in downtown Damietta.</p>',
      address: 'El-Mahatta Square, El-Tahrir St, Downtown Damietta',
      extraInfo: {
        trainLines: ['Damietta - Tanta - Cairo Express', 'Damietta - Mansoura Local'],
        facilities: ['Ticket office', 'Waiting lounge', 'Taxi rank', 'Kiosks'],
        transportType: 'Railway'
      }
    },
    imageUrl: 'https://images.unsplash.com/photo-1515165562839-978bbcf18277?auto=format&fit=crop&w=1600&q=80',
    imageTitle: 'محطة قطارات دمياط'
  },
  {
    slug: 'shatta-central-bus-terminal',
    latitude: 31.3970,
    longitude: 31.8310,
    phone: null,
    email: null,
    website: null,
    googleMapsUrl: 'https://maps.google.com/?q=31.3970,31.8310',
    isFeatured: true,
    isVerified: true,
    openingHours: {
      saturday: { open: '00:00', close: '23:59', closed: false },
      sunday: { open: '00:00', close: '23:59', closed: false },
      monday: { open: '00:00', close: '23:59', closed: false },
      tuesday: { open: '00:00', close: '23:59', closed: false },
      wednesday: { open: '00:00', close: '23:59', closed: false },
      thursday: { open: '00:00', close: '23:59', closed: false },
      friday: { open: '00:00', close: '23:59', closed: false },
    },
    ar: {
      name: 'مجمع مواقف شطا العمومي بدمياط',
      shortDescription: 'أكبر مجمع مواقف بالمحافظة للنقل الداخلي بين المراكز والسفر إلى جميع المحافظات المصرية',
      description: '<p>يعد <strong>مجمع مواقف شطا</strong> المركز العصبي لحركة النقل البري في محافظة دمياط. ينطلق منه أسطول الميكروباصات والحافلات إلى القاهرة (عبود ورمسيس والمرج)، الإسكندرية، بورسعيد، الإسماعيلية، السويس، والمنصورة، إلى جانب خطوط مراكز فارسكور والزرقا وكفر سعد.</p>',
      address: 'طريق دمياط - بورسعيد السريع، منطقة شطا، مدخل مدينة دمياط',
      extraInfo: {
        routes: ['القاهرة (عبود/المرج)', 'الإسكندرية (محرم بك)', 'بورسعيد', 'المنصورة', 'فارسكور والزرقا'],
        facilities: ['أرصفة مغطاة', 'محلات وخدمات مسافرين', 'نقطة أمنية', 'مسجد'],
        transportType: 'ميكروباص وأتوبيس بين المحافظات'
      }
    },
    en: {
      name: 'Shatta Central Bus & Microbus Terminal',
      shortDescription: 'The largest intercity and regional transit hub in Damietta connecting to all major Egyptian cities',
      description: '<p>The <strong>Shatta Transport Complex</strong> is Damietta’s foremost passenger interchange, providing 24/7 microbus and regional coach connections to Cairo, Alexandria, Port Said, Mansoura, and all domestic districts.</p>',
      address: 'Damietta - Port Said Highway, Shatta, Damietta Entrance',
      extraInfo: {
        routes: ['Cairo (Aboud/Marg)', 'Alexandria (Moharam Bek)', 'Port Said', 'Mansoura', 'Faraskour & Zarqa'],
        facilities: ['Covered platforms', 'Retail stalls', 'Police post', 'Mosque'],
        transportType: 'Intercity Microbus & Coach'
      }
    },
    imageUrl: 'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=1600&q=80',
    imageTitle: 'موقف شطا الإقليمي'
  },
  {
    slug: 'ras-el-bar-central-terminal',
    latitude: 31.5030,
    longitude: 31.8210,
    phone: null,
    email: null,
    website: null,
    googleMapsUrl: 'https://maps.google.com/?q=31.5030,31.8210',
    isFeatured: true,
    isVerified: true,
    openingHours: {
      saturday: { open: '00:00', close: '23:59', closed: false },
      sunday: { open: '00:00', close: '23:59', closed: false },
      monday: { open: '00:00', close: '23:59', closed: false },
      tuesday: { open: '00:00', close: '23:59', closed: false },
      wednesday: { open: '00:00', close: '23:59', closed: false },
      thursday: { open: '00:00', close: '23:59', closed: false },
      friday: { open: '00:00', close: '23:59', closed: false },
    },
    ar: {
      name: 'موقف رأس البر العمومي (شارع 109)',
      shortDescription: 'المحطة المركزية لسيارات الميكروباص والأتوبيس الرابطة بين مصيف رأس البر ومدينة دمياط والمحافظات',
      description: '<p>المحطة الرئيسية لوصول ومغادرة رواد ومصطافي مدينة رأس البر، حيث تنطلق منها رحلات مكوكية مستمرة على مدار الساعة إلى مدينة دمياط (باب الحرس والمحطة)، فضلاً عن الرحلات المباشرة للمنصورة والقاهرة خلال موسم الصيف.</p>',
      address: 'شارع 109، بجوار البوابة الرئيسية، مدينة رأس البر',
      extraInfo: {
        routes: ['رأس البر - دمياط (باب الحرس)', 'رأس البر - دمياط (المحطة)', 'رأس البر - المنصورة (صيفي)'],
        facilities: ['أرصفة انتظار', 'موقف سيارات ملاكي مجاور', 'كافتيريات'],
        transportType: 'ميكروباص سياحي ومحلي'
      }
    },
    en: {
      name: 'Ras El Bar Central Microbus Terminal',
      shortDescription: 'Central passenger terminal serving commuters and vacationers between Ras El Bar and Damietta city',
      description: '<p>The primary arrival and departure station for the Mediterranean resort town of Ras El Bar, operating high-frequency shuttles to Damietta City and seasonal express lines across the Delta.</p>',
      address: 'Street 109, Near Main Gate, Ras El Bar, Damietta',
      extraInfo: {
        routes: ['Ras El Bar - Damietta City Center', 'Ras El Bar - Bab El-Haras', 'Ras El Bar - Mansoura'],
        facilities: ['Passenger queues', 'Adjacent parking', 'Cafeterias'],
        transportType: 'Resort Shuttle & Microbus'
      }
    },
    imageUrl: 'https://images.unsplash.com/photo-1570125909232-eb263c188f7e?auto=format&fit=crop&w=1600&q=80',
    imageTitle: 'موقف رأس البر'
  },
  {
    slug: 'new-damietta-central-terminal',
    latitude: 31.4320,
    longitude: 31.6680,
    phone: null,
    email: null,
    website: null,
    googleMapsUrl: 'https://maps.google.com/?q=31.4320,31.6680',
    isFeatured: false,
    isVerified: true,
    openingHours: {
      saturday: { open: '00:00', close: '23:59', closed: false },
      sunday: { open: '00:00', close: '23:59', closed: false },
      monday: { open: '00:00', close: '23:59', closed: false },
      tuesday: { open: '00:00', close: '23:59', closed: false },
      wednesday: { open: '00:00', close: '23:59', closed: false },
      thursday: { open: '00:00', close: '23:59', closed: false },
      friday: { open: '00:00', close: '23:59', closed: false },
    },
    ar: {
      name: 'موقف دمياط الجديدة المركزي',
      shortDescription: 'الموقف الرئيسي لخدمة طلاب جامعة دمياط والمنطقة الصناعية والتنقل بين دمياط الجديدة والمحافظات',
      description: '<p>يخدم <strong>موقف دمياط الجديدة المركزي</strong> آلاف الطلاب وسكان المدينة والمنطقة الصناعية، ويوفر خطوطاً دورية ومنتظمة إلى المنصورة، دمياط القديمة، بلطيم، وكفر الشيخ، بالإضافة إلى خطوط النقل الداخلي (السرفيس).</p>',
      address: 'المنطقة المركزية، المجاورة الأولى، مدينة دمياط الجديدة',
      extraInfo: {
        routes: ['دمياط الجديدة - المنصورة', 'دمياط الجديدة - دمياط القديمة', 'دمياط الجديدة - القاهرة', 'سرفيس الأحياء الداخلية'],
        facilities: ['تنظيم آلي للمسارات', 'مظلات شمسية', 'محيط تجاري متكامل'],
        transportType: 'ميكروباص ونقل جماعي'
      }
    },
    en: {
      name: 'New Damietta Central Transport Hub',
      shortDescription: 'Primary transit terminal serving Damietta University students, the industrial zone, and intercity routes',
      description: '<p>Serving university students and residents of New Damietta, this central station provides structured microbus links to Mansoura, Old Damietta City, Cairo, and coastal towns.</p>',
      address: 'Central Commercial District, 1st Neighborhood, New Damietta',
      extraInfo: {
        routes: ['New Damietta - Mansoura', 'New Damietta - Old Damietta', 'New Damietta - Cairo', 'Internal City Shuttles'],
        facilities: ['Sheltered platforms', 'Commercial services', 'Restrooms'],
        transportType: 'Urban & Student Transit'
      }
    },
    imageUrl: 'https://images.unsplash.com/photo-1525966222134-fcfa99b8ae77?auto=format&fit=crop&w=1600&q=80',
    imageTitle: 'موقف دمياط الجديدة'
  },
  {
    slug: 'ras-el-bar-ezbet-el-borg-nile-ferry',
    latitude: 31.5075,
    longitude: 31.8410,
    phone: null,
    email: null,
    website: null,
    googleMapsUrl: 'https://maps.google.com/?q=31.5075,31.8410',
    isFeatured: true,
    isVerified: true,
    openingHours: {
      saturday: { open: '05:00', close: '01:00', closed: false },
      sunday: { open: '05:00', close: '01:00', closed: false },
      monday: { open: '05:00', close: '01:00', closed: false },
      tuesday: { open: '05:00', close: '01:00', closed: false },
      wednesday: { open: '05:00', close: '01:00', closed: false },
      thursday: { open: '05:00', close: '01:00', closed: false },
      friday: { open: '05:00', close: '01:00', closed: false },
    },
    ar: {
      name: 'معدية رأس البر - عزبة البرج النيلية',
      shortDescription: 'وسيلة النقل المائي التراثية السريعة لعبور فرع دمياط بنهر النيل بين مدينة عزبة البرج ومدينة رأس البر',
      description: '<p>تعتبر <strong>معدية النيل</strong> بين رأس البر وعزبة البرج تجربة نقل استثنائية وتاريخية تختصر زمن التنقل البري بين المدينتين إلى 5 دقائق فقط عبر مياه النيل، وتستوعب مئات الركاب والدراجات وتوفر إطلالة بديعة على أسطول الصيد المصري الأضخم في عزبة البرج.</p>',
      address: 'مرسى المعدية، شارع النيل، رأس البر (في مواجهة مرسى عزبة البرج)',
      extraInfo: {
        crossingDuration: '5 دقائق',
        ticketPrice: 'تعريفة رمزية موحدة',
        vehicleAccess: 'مشاة ودراجات فقط',
        transportType: 'نقل نهري'
      }
    },
    en: {
      name: 'Ras El Bar - Ezbet El Borg Nile Passenger Ferry',
      shortDescription: 'Historic river ferry providing 5-minute passenger crossings across the Nile between Ezbet El Borg and Ras El Bar',
      description: '<p>A classic water transport experience connecting Egypt’s largest fishing port at Ezbet El Borg with the tranquil riverfront of Ras El Bar, bypassing road traffic with a picturesque 5-minute Nile crossing.</p>',
      address: 'Nile Street Ferry Terminal, Ras El Bar / Opposite Ezbet El Borg Dock',
      extraInfo: {
        crossingDuration: '5 minutes',
        ticketPrice: 'Standard nominal fare',
        vehicleAccess: 'Pedestrians and bicycles only',
        transportType: 'River Ferry'
      }
    },
    imageUrl: 'https://images.unsplash.com/photo-1559136555-9303baea8ebd?auto=format&fit=crop&w=1600&q=80',
    imageTitle: 'معدية النيل برأس البر'
  },
  {
    slug: 'bab-el-haras-transit-terminal',
    latitude: 31.4235,
    longitude: 31.8180,
    phone: null,
    email: null,
    website: null,
    googleMapsUrl: 'https://maps.google.com/?q=31.4235,31.8180',
    isFeatured: false,
    isVerified: true,
    openingHours: {
      saturday: { open: '00:00', close: '23:59', closed: false },
      sunday: { open: '00:00', close: '23:59', closed: false },
      monday: { open: '00:00', close: '23:59', closed: false },
      tuesday: { open: '00:00', close: '23:59', closed: false },
      wednesday: { open: '00:00', close: '23:59', closed: false },
      thursday: { open: '00:00', close: '23:59', closed: false },
      friday: { open: '00:00', close: '23:59', closed: false },
    },
    ar: {
      name: 'موقف باب الحرس بدمياط',
      shortDescription: 'محطة النقل الحيوي الداخلي الرابطة بين أحياء مدينة دمياط ومصيف رأس البر وعزبة البرج وقرى المركز',
      description: '<p>يقع <strong>موقف باب الحرس</strong> في مفترق طرق استراتيجي شمال مدينة دمياط القديمة، وهو المحطة المفضلة للانتقال السريع لركاب رأس البر والشيخ ضرغام وعزبة البرج، ونقطة التقاء رئيسية لحركة الميكروباص والسرفيس.</p>',
      address: 'ميدان باب الحرس، تقاطع طريق المحور وطريق رأس البر القديم، دمياط',
      extraInfo: {
        routes: ['دمياط - رأس البر', 'دمياط - عزبة البرج', 'دمياط - الشيخ ضرغام', 'خطوط سرفيس الأعصر والمنيا'],
        facilities: ['أكشاك تذاكر ومأكولات', 'موقف سيارات أجرة تاكسي'],
        transportType: 'سرفيس وميكروباص محلي'
      }
    },
    en: {
      name: 'Bab El-Haras Local Transit Terminal',
      shortDescription: 'Strategic urban microbus hub linking central Damietta to Ras El Bar, Ezbet El Borg, and northern districts',
      description: '<p>Conveniently located at a northern junction of Damietta City, Bab El-Haras is the primary hub for fast shuttles to Ras El Bar, the fishing community of Ezbet El Borg, and citywide neighborhoods.</p>',
      address: 'Bab El-Haras Square, Old Ras El Bar Road, Damietta',
      extraInfo: {
        routes: ['Damietta - Ras El Bar', 'Damietta - Ezbet El Borg', 'Damietta - El-Sheikh Dergham', 'City Internal Loops'],
        facilities: ['Taxi ranks', 'Kiosks'],
        transportType: 'Urban Transit & Microbus'
      }
    },
    imageUrl: 'https://images.unsplash.com/photo-1509749837427-ac94a2553d0e?auto=format&fit=crop&w=1600&q=80',
    imageTitle: 'موقف باب الحرس'
  },
  {
    slug: 'west-delta-bus-station-damietta',
    latitude: 31.4192,
    longitude: 31.8098,
    phone: '0572322500',
    email: null,
    website: 'https://superjet.com.eg',
    googleMapsUrl: 'https://maps.google.com/?q=31.4192,31.8098',
    isFeatured: false,
    isVerified: true,
    openingHours: {
      saturday: { open: '06:00', close: '23:30', closed: false },
      sunday: { open: '06:00', close: '23:30', closed: false },
      monday: { open: '06:00', close: '23:30', closed: false },
      tuesday: { open: '06:00', close: '23:30', closed: false },
      wednesday: { open: '06:00', close: '23:30', closed: false },
      thursday: { open: '06:00', close: '23:30', closed: false },
      friday: { open: '06:00', close: '23:30', closed: false },
    },
    ar: {
      name: 'محطة حافلات غرب ووسط الدلتا والسوبرجيت',
      shortDescription: 'محطة حافلات النقل البري السياحي الفاخر الرابطة بين دمياط والقاهرة والإسكندرية ومدن القناة وشرم الشيخ',
      description: '<p>توفر <strong>محطة غرب ووسط الدلتا والسوبرجيت</strong> على كورنيش النيل بدمياط رحلات حافلات مكيفة فاخرة ومريحة للمسافرين لرحلات المسافات الطويلة بين دمياط والعاصمة والمطارات والمقاصد السياحية في البحر الأحمر وسيناء.</p>',
      address: 'شارع كورنيش النيل، أمام كوبري دمياط المعدني القديم، دمياط',
      extraInfo: {
        routes: ['دمياط - القاهرة (ألماظة والترجمان)', 'دمياط - الإسكندرية', 'دمياط - شرم الشيخ والغردقة'],
        facilities: ['صالة انتظار مكيفة', 'مكتب حجز مسبق', 'شحن طرود وأمتعة'],
        transportType: 'حافلات بولمان وسوبرجيت'
      }
    },
    en: {
      name: 'West Delta & Superjet Coach Terminal',
      shortDescription: 'Long-distance express luxury coach terminal with direct routes to Cairo, Alexandria, and Red Sea resorts',
      description: '<p>Located prominently along the Nile Corniche, the terminal operates modern air-conditioned coaches connecting Damietta to Cairo airports, Alexandria, and South Sinai resort destinations.</p>',
      address: 'Nile Corniche St, Opposite Historic Metal Bridge, Damietta',
      extraInfo: {
        routes: ['Damietta - Cairo (Almaza/Torgoman)', 'Damietta - Alexandria', 'Damietta - Sharm El Sheikh'],
        facilities: ['Air-conditioned lounge', 'Pre-booking counter', 'Luggage check-in'],
        transportType: 'Express Coach'
      }
    },
    imageUrl: 'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=1600&q=80',
    imageTitle: 'محطة السوبرجيت وغرب الدلتا'
  },
  {
    slug: 'kafr-saad-railway-station',
    latitude: 31.3530,
    longitude: 31.6920,
    phone: null,
    email: null,
    website: 'https://enr.gov.eg',
    googleMapsUrl: 'https://maps.google.com/?q=31.3530,31.6920',
    isFeatured: false,
    isVerified: true,
    openingHours: {
      saturday: { open: '05:30', close: '22:30', closed: false },
      sunday: { open: '05:30', close: '22:30', closed: false },
      monday: { open: '05:30', close: '22:30', closed: false },
      tuesday: { open: '05:30', close: '22:30', closed: false },
      wednesday: { open: '05:30', close: '22:30', closed: false },
      thursday: { open: '05:30', close: '22:30', closed: false },
      friday: { open: '05:30', close: '22:30', closed: false },
    },
    ar: {
      name: 'محطة قطار كفر سعد',
      shortDescription: 'محطة قطارات السكة الحديد الرئيسية لخدمة مركز كفر سعد وقرى جنوب المحافظة',
      description: '<p>محطة حيوية على خط سكة حديد (طنطا - المنصورة - دمياط)، تقدم خدمات الركاب اليومية للعاملين والمزارعين والطلاب في مركز كفر سعد وجنوب المحافظة، مع وصول سهل للطريق السريع الدولي.</p>',
      address: 'طريق المحطة، مدينة كفر سعد، محافظة دمياط',
      extraInfo: {
        trainLines: ['خط المنصورة - دمياط', 'خط القاهرة - دمياط'],
        facilities: ['رصيف ركاب', 'شباك تذاكر محلي'],
        transportType: 'سكة حديد إقليمية'
      }
    },
    en: {
      name: 'Kafr Saad Railway Station',
      shortDescription: 'Key regional railway station serving the southern Kafr Saad district of Damietta Governorate',
      description: '<p>An essential stop on the Lower Egypt railway corridor connecting southern Damietta agricultural and urban communities with Mansoura, Tanta, and Cairo.</p>',
      address: 'El-Mahatta St, Kafr Saad City, Damietta',
      extraInfo: {
        trainLines: ['Mansoura - Damietta Line', 'Cairo - Damietta Line'],
        facilities: ['Passenger platform', 'Local ticket counter'],
        transportType: 'Regional Rail'
      }
    },
    imageUrl: 'https://images.unsplash.com/photo-1474487548417-781cb71495f3?auto=format&fit=crop&w=1600&q=80',
    imageTitle: 'محطة قطار كفر سعد'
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
