import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseFilePipe,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { serveFile, StorageDisk } from '@nestjs/storage';
import { z } from 'zod';
import { CvsService, MAX_CV_BYTES, type UploadedCv } from './cvs.service.js';

const idParam = z.coerce.number().int().positive().max(2_147_483_647);

@Controller('profile/cvs')
export class CvsController {
  constructor(
    private readonly cvs: CvsService,
    private readonly disk: StorageDisk,
  ) {}

  // My CVs, newest first, each with how many applications were sent with it
  @Get()
  list() {
    return this.cvs.list();
  }

  // multipart/form-data with the PDF in the field "file". 201 with the CV;
  // 400 not_pdf, 409 cv_duplicate (the same file again), 413 over 5 MB
  @Post()
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_CV_BYTES, files: 1 } }),
  )
  upload(@UploadedFile(new ParseFilePipe()) file: UploadedCv) {
    return this.cvs.upload(file);
  }

  // The PDF itself, shown in the browser; ranges and ETags from serveFile
  @Get(':id/file')
  async file(
    @Param('id', { schema: idParam }) id: number,
    @Req() req: unknown,
    @Res({ passthrough: true }) res: unknown,
  ) {
    const { storageKey, filename } = await this.cvs.locate(id);
    return serveFile(this.disk, storageKey, {
      req,
      res,
      filename,
      disposition: 'inline',
    });
  }

  // 204; applications sent with it keep their status, without the CV
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', { schema: idParam }) id: number) {
    return this.cvs.remove(id);
  }
}
